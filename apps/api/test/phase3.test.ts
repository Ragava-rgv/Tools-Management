import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { verhoeffCheckDigit } from "@tr/shared";
import { app } from "../src/index";
import { addUser, call, loginOwner, makeShop, resetDb, seedOwner } from "./helpers";

const aadhaar = (first11: string) => first11 + verhoeffCheckDigit(first11);
const AAD1 = aadhaar("23456789012");
const AAD2 = aadhaar("34567890123");

let ownerToken: string;
let A: { shopId: number; adminToken: string; userToken: string };
let B: { shopId: number; adminToken: string; userToken: string };

const jpeg = (n = 2000) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const raw = (method: string, path: string, token: string | null, body: Uint8Array, type = "image/jpeg") =>
  app.request(path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": type, "cf-connecting-ip": `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: (method === "GET" || method === "HEAD" ? undefined : body) as BodyInit | undefined }, env);

const tool = (over: object = {}) => ({
  name: "Hammer drill", brand: "Bosch", category: "Drilling", art: "Drill", ratePaise: 25000, usualDepositPaise: 100000,
  repairCostPaise: 30000, lowStock: 1,
  units: [{ code: "drill-01", purchasePricePaise: 420000 }, { code: "drill-02", purchasePricePaise: 420000 }],
  ...over,
});
const customer = (over: object = {}) => ({
  name: "Ravi Kumar", mobile: "9876543210", idType: "Aadhaar", idNumber: AAD1, address: "12 Market Road", agreed: true, ...over,
});
const addTool = async (token: string, over: object = {}) => (await call("POST", "/tools", { token, body: tool(over) })).json.id as number;
const addCust = async (token: string, over: object = {}) => (await call("POST", "/customers", { token, body: customer(over) })).json.customer.id as number;
const strings = (o: unknown): string => JSON.stringify(o);

async function shop(name: string, adminMobile: string, userMobile: string) {
  const s = await makeShop(ownerToken, name, adminMobile);
  const u = await addUser(s.adminToken, `${name} user`, userMobile);
  return { shopId: s.shopId, adminToken: s.adminToken, userToken: u.token! };
}

beforeEach(async () => {
  await resetDb();
  for (const t of ["subscription_payments", "settings", "customers", "units", "tools"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  ownerToken = await loginOwner(await seedOwner());
  A = await shop("Alpha", "9876500001", "9876500002");
  B = await shop("Bravo", "9876500011", "9876500012");
});

describe("tools and units", () => {
  it("a shop user never receives purchase prices or repair cost", async () => {
    const id = await addTool(A.adminToken);
    const list = await call("GET", "/tools", { token: A.userToken });
    const one = await call("GET", `/tools/${id}`, { token: A.userToken });
    for (const body of [list.json, one.json]) {
      expect(strings(body)).not.toMatch(/purchase|repairCost/i);
      expect(strings(body)).not.toContain("420000");
    }
    expect(one.json.tool.units).toHaveLength(2);
    expect(one.json.tool.counts.available).toBe(2);
    // the admin does see them
    const admin = await call("GET", `/tools/${id}`, { token: A.adminToken });
    expect(admin.json.tool.units[0].purchasePricePaise).toBe(420000);
    expect(admin.json.tool.repairCostPaise).toBe(30000);
  });

  it("only the admin can add, edit or delete tools", async () => {
    const id = await addTool(A.adminToken);
    expect((await call("POST", "/tools", { token: A.userToken, body: tool() })).status).toBe(403);
    expect((await call("PUT", `/tools/${id}`, { token: A.userToken, body: tool() })).status).toBe(403);
    expect((await call("DELETE", `/tools/${id}`, { token: A.userToken })).status).toBe(403);
    expect((await call("PUT", `/tools/${id}/photo`, { token: A.userToken })).status).toBe(403);
  });

  it("unit codes are upper-cased, unique in a shop, and free to reuse in another shop", async () => {
    await addTool(A.adminToken);
    const again = await call("POST", "/tools", { token: A.adminToken, body: tool({ name: "Other", units: [{ code: "DRILL-01" }] }) });
    expect(again.status).toBe(409);
    expect(again.json.error).toMatch(/^code_in_use/);
    // the failed tool was not left behind
    expect((await call("GET", "/tools", { token: A.adminToken })).json.tools).toHaveLength(1);
    expect((await call("POST", "/tools", { token: B.adminToken, body: tool() })).status).toBe(201);
    const same = await call("POST", "/tools", { token: A.adminToken, body: tool({ name: "Dup", units: [{ code: "x-1" }, { code: "X-1" }] }) });
    expect(same.status).toBe(409);
  });

  it("a missing purchase price is allowed and shown as missing to the admin", async () => {
    const id = await addTool(A.adminToken, { units: [{ code: "SAW-01" }] });
    const t = (await call("GET", `/tools/${id}`, { token: A.adminToken })).json.tool;
    expect(t.units[0].purchasePricePaise).toBeNull();
  });

  it("edits units: add, change price, remove; deleted codes can be reused", async () => {
    const id = await addTool(A.adminToken);
    const cur = (await call("GET", `/tools/${id}`, { token: A.adminToken })).json.tool;
    const [u1] = cur.units;
    const put = await call("PUT", `/tools/${id}`, {
      token: A.adminToken,
      body: tool({ units: [{ id: u1.id, code: u1.code, purchasePricePaise: 500000 }, { code: "DRILL-03" }] }),
    });
    expect(put.status).toBe(200);
    const after = (await call("GET", `/tools/${id}`, { token: A.adminToken })).json.tool;
    expect(after.units.map((u: any) => u.code).sort()).toEqual(["DRILL-01", "DRILL-03"]);
    expect(after.units.find((u: any) => u.code === "DRILL-01").purchasePricePaise).toBe(500000);
    // DRILL-02 was removed, so another tool may use it
    expect((await call("POST", "/tools", { token: A.adminToken, body: tool({ name: "New", units: [{ code: "DRILL-02" }] }) })).status).toBe(201);
    // a unit id from another tool is refused
    const bad = await call("PUT", `/tools/${id}`, { token: A.adminToken, body: tool({ units: [{ id: 999999, code: "ZZ-1" }] }) });
    expect(bad.status).toBe(400);
  });

  it("units on rent or held cannot be removed, deleted or reset by the admin", async () => {
    const id = await addTool(A.adminToken);
    const cur = (await call("GET", `/tools/${id}`, { token: A.adminToken })).json.tool;
    await env.DB.prepare("UPDATE units SET state = 'on_rent' WHERE id = ?").bind(cur.units[0].id).run();
    const keepOnly = await call("PUT", `/tools/${id}`, { token: A.adminToken, body: tool({ units: [{ id: cur.units[1].id, code: cur.units[1].code }] }) });
    expect(keepOnly.status).toBe(409);
    const reset = await call("PUT", `/tools/${id}`, {
      token: A.adminToken,
      body: tool({ units: cur.units.map((u: any) => ({ id: u.id, code: u.code, state: "available" })) }),
    });
    expect(reset.status).toBe(200);
    const row = await env.DB.prepare("SELECT state FROM units WHERE id = ?").bind(cur.units[0].id).first<any>();
    expect(row.state).toBe("on_rent");
    expect((await call("DELETE", `/tools/${id}`, { token: A.adminToken })).status).toBe(409);
  });

  it("deleting a tool keeps its rows for history and frees the codes", async () => {
    const id = await addTool(A.adminToken);
    expect((await call("DELETE", `/tools/${id}`, { token: A.adminToken })).status).toBe(200);
    expect((await call("GET", `/tools/${id}`, { token: A.adminToken })).status).toBe(404);
    const row = await env.DB.prepare("SELECT deleted_at FROM tools WHERE id = ?").bind(id).first<any>();
    expect(row.deleted_at).not.toBeNull();
    expect((await call("POST", "/tools", { token: A.adminToken, body: tool() })).status).toBe(201);
  });

  it("lists 50 at a time, and searches by name, brand, category and unit code", async () => {
    for (let i = 0; i < 52; i++) await addTool(A.adminToken, { name: `Tool ${String(i).padStart(2, "0")}`, units: [{ code: `T${i}-01` }] });
    const p1 = (await call("GET", "/tools", { token: A.userToken })).json;
    expect(p1.tools).toHaveLength(50);
    expect(p1.more).toBe(true);
    expect((await call("GET", "/tools?offset=50", { token: A.userToken })).json.tools).toHaveLength(2);
    expect((await call("GET", "/tools?q=t51-01", { token: A.userToken })).json.tools.map((t: any) => t.name)).toEqual(["Tool 51"]);
    expect((await call("GET", "/tools?q=bosch", { token: A.userToken })).json.tools).toHaveLength(50);
    expect((await call("GET", "/tools?category=Nope", { token: A.userToken })).json.tools).toHaveLength(0);
    expect((await call("GET", "/tools", { token: A.userToken })).json.categories).toEqual(["Drilling"]);
  });

  it("low stock is flagged when available units reach the alert number", async () => {
    const id = await addTool(A.adminToken, { lowStock: 1 });
    expect((await call("GET", `/tools/${id}`, { token: A.userToken })).json.tool.lowStockNow).toBe(false);
    await env.DB.prepare("UPDATE units SET state = 'repair' WHERE tool_id = ? AND code = 'DRILL-01'").bind(id).run();
    expect((await call("GET", `/tools/${id}`, { token: A.userToken })).json.tool.lowStockNow).toBe(true);
  });
});

describe("customers", () => {
  it("never sends a full Aadhaar number, and never writes one to the activity log", async () => {
    const id = await addCust(A.userToken);
    const all = [
      (await call("GET", "/customers", { token: A.adminToken })).json,
      (await call("GET", `/customers/${id}`, { token: A.userToken })).json,
      (await call("GET", "/customers?q=2345", { token: A.userToken })).json,
    ];
    for (const b of all) {
      expect(strings(b)).not.toContain(AAD1);
      expect(strings(b)).toContain(`XXXX XXXX ${AAD1.slice(-4)}`);
    }
    const acts = await env.DB.prepare("SELECT action, record FROM activity").all<any>();
    expect(strings(acts.results)).not.toContain(AAD1);
    expect(strings(acts.results)).not.toContain("9876543210");
  });

  it("checks mobile, Aadhaar check digit, voter ID and the agreement", async () => {
    const post = (b: object) => call("POST", "/customers", { token: A.userToken, body: customer(b) });
    expect((await post({ mobile: "1234567890" })).status).toBe(400);
    const badAad = await post({ idNumber: AAD1.slice(0, 11) + ((Number(AAD1[11]) + 1) % 10) });
    expect(badAad.status).toBe(400);
    expect(badAad.json.field).toBe("idNumber");
    expect((await post({ idNumber: aadhaar("03456789012") })).status).toBe(400);
    expect((await post({ agreed: false })).status).toBe(400);
    expect((await post({ idType: "Voter ID", idNumber: "AB12345678" })).status).toBe(400);
    expect((await post({ idType: "Voter ID", idNumber: " abc 1234567 ", mobile: "+91 98765 11111" })).status).toBe(201);
  });

  it("catches a duplicate mobile or ID number and shows the existing customer with colour", async () => {
    await addCust(A.userToken);
    const sameMobile = await call("POST", "/customers", { token: A.adminToken, body: customer({ idNumber: AAD2, mobile: "+91 98765 43210" }) });
    expect(sameMobile.status).toBe(409);
    expect(sameMobile.json.error).toBe("duplicate_mobile");
    expect(sameMobile.json.existing).toMatchObject({ name: "Ravi Kumar", colour: "yellow", colourLabel: "OK" });
    const sameId = await call("POST", "/customers", { token: A.adminToken, body: customer({ mobile: "9876511111", idNumber: AAD1.replace(/(\d{4})(\d{4})(\d{4})/, "$1 $2 $3") }) });
    expect(sameId.json.error).toBe("duplicate_id");
    // the same numbers are fine in another shop
    expect((await call("POST", "/customers", { token: B.adminToken, body: customer() })).status).toBe(201);
  });

  it("editing keeps the saved ID when none is sent, and catches clashes with others", async () => {
    const id = await addCust(A.userToken);
    const other = await addCust(A.userToken, { name: "Meena", mobile: "9876511111", idNumber: AAD2 });
    const { idNumber: _skip, ...noId } = customer({ name: "Ravi K", address: "New address" });
    const ok = await call("PUT", `/customers/${id}`, { token: A.userToken, body: noId });
    expect(ok.status).toBe(200);
    expect(ok.json.customer.name).toBe("Ravi K");
    expect(ok.json.customer.idMasked).toBe(`XXXX XXXX ${AAD1.slice(-4)}`);
    const clash = await call("PUT", `/customers/${id}`, { token: A.userToken, body: { ...noId, mobile: "9876511111" } });
    expect(clash.json.error).toBe("duplicate_mobile");
    expect(clash.json.existing.id).toBe(other);
    const typeChange = await call("PUT", `/customers/${id}`, { token: A.userToken, body: { ...noId, idType: "Voter ID" } });
    expect(typeChange.status).toBe(400);
  });

  it("searches by mobile, Aadhaar, voter ID and name, only inside the shop", async () => {
    await addCust(A.userToken);
    await addCust(A.userToken, { name: "Meena Selvam", mobile: "9123456780", idType: "Voter ID", idNumber: "xyz0000002" });
    await addCust(B.adminToken, { name: "Ravi Other", mobile: "9876543211", idNumber: AAD2 });
    const names = async (q: string) => (await call("GET", `/customers?q=${encodeURIComponent(q)}`, { token: A.userToken })).json.customers.map((c: any) => c.name);
    expect(await names("98765")).toEqual(["Ravi Kumar"]);
    expect(await names("+91 9876543210")).toEqual(["Ravi Kumar"]);
    expect(await names("2345 6789")).toEqual(["Ravi Kumar"]);
    expect(await names("xyz")).toEqual(["Meena Selvam"]);
    expect(await names("XYZ0000002")).toEqual(["Meena Selvam"]);
    expect(await names("mee")).toEqual(["Meena Selvam"]);
    expect(await names("ravi")).toEqual(["Ravi Kumar"]); // not the other shop's Ravi
    expect(await names("zzz")).toEqual([]);
  });

  it("colour: new customer is OK; only the admin can set it, with a reason", async () => {
    const id = await addCust(A.userToken);
    expect((await call("GET", `/customers/${id}`, { token: A.userToken })).json.customer).toMatchObject({ colour: "yellow", colourWhy: "New customer" });
    expect((await call("POST", `/customers/${id}/colour`, { token: A.userToken, body: { colour: "green", reason: "known" } })).status).toBe(403);
    expect((await call("POST", `/customers/${id}/colour`, { token: A.adminToken, body: { colour: "green" } })).status).toBe(400);
    expect((await call("POST", `/customers/${id}/colour`, { token: A.adminToken, body: { colour: "green", reason: "known family" } })).status).toBe(200);
    const c = (await call("GET", `/customers/${id}`, { token: A.userToken })).json.customer;
    expect(c).toMatchObject({ colour: "green", colourLabel: "Good", overridden: true });
    expect(c.colourWhy).toContain("known family");
    await call("POST", `/customers/${id}/colour`, { token: A.adminToken, body: { colour: null } });
    expect((await call("GET", `/customers/${id}`, { token: A.userToken })).json.customer.colour).toBe("yellow");
  });

  it("only the admin can delete; photos are removed and the number is freed", async () => {
    const id = await addCust(A.userToken);
    await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg());
    expect((await call("DELETE", `/customers/${id}`, { token: A.userToken })).status).toBe(403);
    expect((await call("DELETE", `/customers/${id}`, { token: A.adminToken })).status).toBe(200);
    expect((await call("GET", `/customers/${id}`, { token: A.adminToken })).status).toBe(404);
    expect((await env.PHOTOS.list()).objects).toHaveLength(0);
    expect((await call("POST", "/customers", { token: A.userToken, body: customer() })).status).toBe(201);
  });
});

describe("private ID photos", () => {
  it("saves, shows both sides, and records each view", async () => {
    const id = await addCust(A.userToken);
    expect((await call("GET", `/customers/${id}`, { token: A.userToken })).json.customer).toMatchObject({ hasFront: false, hasBack: false });
    expect((await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg(5000))).status).toBe(200);
    expect((await raw("PUT", `/customers/${id}/photos/back`, A.adminToken, jpeg(6000))).status).toBe(200);
    expect((await call("GET", `/customers/${id}`, { token: A.userToken })).json.customer).toMatchObject({ hasFront: true, hasBack: true });
    for (const t of [A.userToken, A.adminToken]) {
      const r = await app.request(`/customers/${id}/photos/front`, { headers: { authorization: `Bearer ${t}` } }, env);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/jpeg");
      expect(r.headers.get("cache-control")).toContain("no-store");
      expect((await r.arrayBuffer()).byteLength).toBe(5000);
    }
    const views = await env.DB.prepare("SELECT COUNT(*) n FROM activity WHERE action = 'id_photo_viewed'").first<any>();
    expect(views.n).toBe(2);
  });

  it("is refused without login, to the owner, and to another shop", async () => {
    const id = await addCust(A.userToken);
    await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg());
    expect((await app.request(`/customers/${id}/photos/front`, {}, env)).status).toBe(401);
    for (const [t, want] of [[ownerToken, 403], [B.adminToken, 404], [B.userToken, 404]] as const) {
      const r = await app.request(`/customers/${id}/photos/front`, { headers: { authorization: `Bearer ${t}` } }, env);
      expect(r.status, String(t === ownerToken)).toBe(want);
    }
    expect((await raw("PUT", `/customers/${id}/photos/front`, B.adminToken, jpeg())).status).toBe(404);
    // stored under the shop's own folder
    const obj = (await env.PHOTOS.list()).objects;
    expect(obj.every((o) => o.key.startsWith(`shops/${A.shopId}/ids/`))).toBe(true);
  });

  it("accepts only real JPEG files up to the size limit, and replaces the old photo", async () => {
    const id = await addCust(A.userToken);
    const png = new Uint8Array(500); png.set([0x89, 0x50, 0x4e, 0x47]);
    expect((await raw("PUT", `/customers/${id}/photos/front`, A.userToken, png, "image/png")).status).toBe(415);
    expect((await raw("PUT", `/customers/${id}/photos/front`, A.userToken, png, "image/jpeg")).status).toBe(415); // wrong bytes, right label
    expect((await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg(300 * 1024))).status).toBe(413);
    expect((await raw("PUT", `/customers/${id}/photos/sideways`, A.userToken, jpeg())).status).toBe(400);
    await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg(1000));
    await raw("PUT", `/customers/${id}/photos/front`, A.userToken, jpeg(1100));
    expect((await env.PHOTOS.list()).objects).toHaveLength(1);
  });

  it("tool pictures: admin uploads, same shop sees, other shop does not", async () => {
    const id = await addTool(A.adminToken);
    expect((await raw("PUT", `/tools/${id}/photo`, A.adminToken, jpeg())).status).toBe(200);
    expect((await call("GET", `/tools/${id}`, { token: A.userToken })).json.tool.hasPhoto).toBe(true);
    expect((await app.request(`/tools/${id}/photo`, { headers: { authorization: `Bearer ${A.userToken}` } }, env)).status).toBe(200);
    expect((await app.request(`/tools/${id}/photo`, { headers: { authorization: `Bearer ${B.adminToken}` } }, env)).status).toBe(404);
    expect((await app.request(`/tools/${id}/photo`, {}, env)).status).toBe(401);
  });
});

describe("Shop A cannot reach Shop B's tools or customers on any route", () => {
  it("every /tools/:id and /customers/:id route gives 404 for another shop's record", async () => {
    const toolId = await addTool(B.adminToken);
    const custId = await addCust(B.adminToken);
    await raw("PUT", `/customers/${custId}/photos/front`, B.adminToken, jpeg());
    const routes = app.routes
      .filter((r) => r.method !== "ALL" && /^\/(tools|customers)\/:id/.test(r.path))
      .map((r) => `${r.method} ${r.path}`)
      .filter((v, i, a) => a.indexOf(v) === i);
    expect(routes.length).toBeGreaterThanOrEqual(11);
    for (const key of routes) {
      const [method, path] = key.split(" ") as [string, string];
      const url = path.replace(":id", String(path.startsWith("/tools") ? toolId : custId)).replace(":side", "front");
      for (const token of [A.adminToken]) {
        let status: number;
        if (path.includes("photo")) status = (await raw(method, url, token, jpeg())).status;
        else {
          const body = path.startsWith("/tools") ? tool() : path.endsWith("/colour") ? { colour: "red", reason: "test reason" } : customer();
          status = (await call(method, url, { token, body: method === "GET" || method === "DELETE" ? undefined : body })).status;
        }
        expect(status, key).toBe(404);
      }
    }
    // nothing of B's changed
    expect((await call("GET", `/tools/${toolId}`, { token: B.adminToken })).json.tool.name).toBe("Hammer drill");
    expect((await call("GET", `/customers/${custId}`, { token: B.adminToken })).json.customer.name).toBe("Ravi Kumar");
    expect((await call("GET", "/tools", { token: A.adminToken })).json.tools).toHaveLength(0);
    expect((await call("GET", "/customers", { token: A.adminToken })).json.customers).toHaveLength(0);
  });

  it("the owner cannot see any shop's tools, customers or photos", async () => {
    const id = await addCust(A.userToken);
    const toolId = await addTool(A.adminToken);
    for (const p of ["/tools", `/tools/${toolId}`, "/customers", `/customers/${id}`, `/customers/${id}/photos/front`]) {
      expect((await call("GET", p, { token: ownerToken })).status, p).toBe(403);
    }
  });
});
