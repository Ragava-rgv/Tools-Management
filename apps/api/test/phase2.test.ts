import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { addDays, addMonths, istDate } from "@tr/shared";
import { addUser, call, completeSetup, login, loginOwner, makeShop, resetDb, seedOwner } from "./helpers";

let ownerToken: string;
const post = (path: string, body: unknown = {}) => call("POST", path, { token: ownerToken, body });
const setUntil = (shopId: number, date: string) =>
  env.DB.prepare("UPDATE shops SET access_until = ? WHERE id = ?").bind(date, shopId).run();
const shopRow = (shopId: number) =>
  env.DB.prepare("SELECT access_until, is_trial, plan_id FROM shops WHERE id = ?").bind(shopId).first<any>();
const today = () => istDate();

async function monthlyPlan() {
  const r = await post("/owner/plans", { name: "Monthly", pricePaise: 100000, months: 1, shopUsers: 2, deviceLimit: 2 });
  return r.json.plan.id as number;
}
const pay = (shopId: number, planId: number | null, extra: object = {}) =>
  post(`/owner/shops/${shopId}/payments`, {
    planId, count: 1, amountPaise: 100000, method: "UPI", paidOn: today(), ...extra,
  });

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("DELETE FROM settings").run();
  await env.DB.prepare("DELETE FROM subscription_payments").run();
  ownerToken = await loginOwner(await seedOwner());
});

describe("new shop", () => {
  it("gets the next Shop ID, a trial from settings, and a working setup link", async () => {
    await call("PUT", "/owner/settings", {
      token: ownerToken,
      body: { graceDays: 5, trialDays: 10, runningCostPaise: 0, appUrl: "https://x.example" },
    });
    const planId = await monthlyPlan();
    const a = await post("/owner/shops", { name: "Alpha", adminName: "Asha", mobile: "9876500001", planId });
    const b = await post("/owner/shops", { name: "Bravo", adminName: "Bala", mobile: "9876500002", planId });
    expect(a.json.shopCode).toMatch(/^SHOP-\d{4}$/);
    expect(Number(b.json.shopCode.slice(5))).toBe(Number(a.json.shopCode.slice(5)) + 1);
    const row = await shopRow(a.json.shopId);
    expect(row.access_until).toBe(addDays(today(), 10));
    expect(row.is_trial).toBe(1);
    expect((await completeSetup(a.json.setupToken)).status).toBe(200);
    expect((await login("9876500001")).status).toBe(200);
  });

  it("takes the user limit from the plan: 1 admin + 2 users, third refused", async () => {
    const planId = await monthlyPlan();
    const r = await post("/owner/shops", { name: "Alpha", adminName: "Asha", mobile: "9876500001", planId });
    await completeSetup(r.json.setupToken);
    const admin = (await login("9876500001")).json.accessToken;
    expect((await addUser(admin, "U1", "9876500002")).status).toBe(201);
    expect((await addUser(admin, "U2", "9876500003")).status).toBe(201);
    expect((await addUser(admin, "U3", "9876500004")).status).toBe(409);
    // the owner path obeys the same limit
    expect((await post(`/owner/shops/${r.json.shopId}/users`, { name: "U3", mobile: "9876500004" })).status).toBe(409);
  });

  it("refuses a mobile that already has a login", async () => {
    await post("/owner/shops", { name: "Alpha", adminName: "Asha", mobile: "9876500001" });
    const r = await post("/owner/shops", { name: "Bravo", adminName: "Bala", mobile: "9876500001" });
    expect(r.status).toBe(409);
  });
});

describe("payments", () => {
  it("extends from the current end date while the plan is running", async () => {
    const planId = await monthlyPlan();
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2099-01-31");
    const r = await pay(shopId, planId);
    expect(r.json.accessUntil).toBe("2099-02-28"); // month end clamps
    expect((await shopRow(shopId)).is_trial).toBe(0);
  });

  it("extends from today when the plan already ended", async () => {
    const planId = await monthlyPlan();
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2020-01-01");
    expect((await pay(shopId, planId)).json.accessUntil).toBe(addMonths(today(), 1));
  });

  it("covers several periods in one payment", async () => {
    const planId = await monthlyPlan();
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2099-01-31");
    expect((await pay(shopId, planId, { count: 3 })).json.accessUntil).toBe("2099-04-30");
  });

  it("a setup fee does not change the date", async () => {
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2099-01-31");
    const r = await pay(shopId, null, { amountPaise: 500000 });
    expect(r.json.accessUntil).toBe("2099-01-31");
    expect((await shopRow(shopId)).access_until).toBe("2099-01-31");
    const list = await call("GET", "/owner/payments", { token: ownerToken });
    expect(list.json.payments[0].kind).toBe("setup");
  });

  it("refuses a future date, and payments survive deleting the shop", async () => {
    const planId = await monthlyPlan();
    const { shopId, shopCode } = await makeShop(ownerToken, "Alpha", "9876500001");
    expect((await pay(shopId, planId, { paidOn: addDays(today(), 2) })).status).toBe(400);
    await pay(shopId, planId);
    expect((await call("DELETE", `/owner/shops/${shopId}`, { token: ownerToken, body: { confirm: "nope" } })).status).toBe(400);
    expect((await call("DELETE", `/owner/shops/${shopId}`, { token: ownerToken, body: { confirm: shopCode.toLowerCase() } })).status).toBe(200);
    const list = await call("GET", "/owner/payments", { token: ownerToken });
    expect(list.json.payments).toHaveLength(1);
    expect(list.json.payments[0].shopName).toBe("Alpha");
    expect((await login("9876500001")).status).toBe(401);
  });

  it("removing a payment leaves the access date alone", async () => {
    const planId = await monthlyPlan();
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2099-01-31");
    await pay(shopId, planId);
    const p = (await call("GET", "/owner/payments", { token: ownerToken })).json.payments[0];
    expect((await call("DELETE", `/owner/payments/${p.id}`, { token: ownerToken })).status).toBe(200);
    expect((await shopRow(shopId)).access_until).toBe("2099-02-28");
  });

  it("csv stops spreadsheet formulas", async () => {
    const { shopId } = await makeShop(ownerToken, "=cmd()", "9876500001");
    await pay(shopId, null, { reference: "+1+1" });
    const res = await app.request("/owner/payments.csv", { headers: { authorization: `Bearer ${ownerToken}` } }, env);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).toContain('"\'=cmd()"');
    expect(text).toContain('"\'+1+1"');
  });

});

describe("the server enforces trial, extra days, view only and blocked", () => {
  const write = (token: string) => call("POST", "/staff", { token, body: { name: "Ravi", mobile: "9876500009" } });

  it("trial works like full access", async () => {
    const { adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    expect((await write(adminToken)).status).toBe(201);
  });

  it("5 extra days keep full access, then view only", async () => {
    const { shopId, adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, addDays(today(), -5)); // ended 5 days ago: last extra day
    expect((await write(adminToken)).status).toBe(201);
    await setUntil(shopId, addDays(today(), -6));
    const w = await write(adminToken);
    expect(w.status).toBe(403);
    expect(w.json.error).toBe("view_only");
    expect((await call("GET", "/staff", { token: adminToken })).status).toBe(200); // can still read
  });

  it("extra days follow the setting", async () => {
    await call("PUT", "/owner/settings", {
      token: ownerToken,
      body: { graceDays: 0, trialDays: 14, runningCostPaise: 0, appUrl: "https://x.example" },
    });
    const { shopId, adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, addDays(today(), -1));
    expect((await write(adminToken)).status).toBe(403);
  });

  it("a payment brings a view-only shop back to full access", async () => {
    const planId = await monthlyPlan();
    const { shopId, adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    await setUntil(shopId, "2020-01-01");
    expect((await write(adminToken)).status).toBe(403);
    await pay(shopId, planId);
    expect((await write(adminToken)).status).toBe(201);
  });

  it("blocked stops everything, reopen restores it, data is kept", async () => {
    const { shopId, adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    expect((await post(`/owner/shops/${shopId}/block`, { reason: "x" })).status).toBe(400); // reason too short
    await post(`/owner/shops/${shopId}/block`, { reason: "unpaid" });
    expect((await call("GET", "/staff", { token: adminToken })).status).toBe(401);
    const shops = (await call("GET", "/owner/shops", { token: ownerToken })).json.shops;
    expect(shops[0].status).toBe("blocked");
    await post(`/owner/shops/${shopId}/reopen`);
    expect((await login("9876500001")).status).toBe(200);
  });
});

describe("overview and lists", () => {
  it("counts shops by status and sums money by month", async () => {
    const planId = await monthlyPlan();
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const b = await makeShop(ownerToken, "Bravo", "9876500002");
    await pay(a.shopId, planId, { amountPaise: 100000 });
    await pay(a.shopId, null, { amountPaise: 500000 });
    await setUntil(b.shopId, addDays(today(), -2));
    const o = (await call("GET", "/owner/overview", { token: ownerToken })).json;
    expect(o.counts.grace).toBe(1);
    expect(o.counts.active).toBe(1);
    expect(o.receivedThisMonth).toBe(600000);
    expect(o.months).toHaveLength(6);
    expect(o.monthlyFromShops).toBe(100000); // only the paying shop, setup fee not counted
  });

  it("pages payments 50 at a time and searches by shop", async () => {
    const { shopId } = await makeShop(ownerToken, "Alpha", "9876500001");
    for (let i = 0; i < 52; i++) await pay(shopId, null, { amountPaise: 100 + i });
    const p1 = (await call("GET", "/owner/payments", { token: ownerToken })).json;
    expect(p1.payments).toHaveLength(50);
    expect(p1.more).toBe(true);
    const p2 = (await call("GET", "/owner/payments?offset=50", { token: ownerToken })).json;
    expect(p2.payments).toHaveLength(2);
    expect((await call("GET", "/owner/payments?q=zzz", { token: ownerToken })).json.payments).toHaveLength(0);
  });
});

describe("plans, shop edit and logins", () => {
  it("refuses deleting a plan that shops use", async () => {
    const planId = await monthlyPlan();
    await post("/owner/shops", { name: "Alpha", adminName: "Asha", mobile: "9876500001", planId });
    expect((await call("DELETE", `/owner/plans/${planId}`, { token: ownerToken })).status).toBe(409);
  });

  it("will not lower the user limit below the users a shop has", async () => {
    const { shopId, adminToken } = await makeShop(ownerToken, "Alpha", "9876500001");
    await addUser(adminToken, "U1", "9876500002");
    await addUser(adminToken, "U2", "9876500003");
    const edit = (shopUsers: number) =>
      call("PUT", `/owner/shops/${shopId}`, {
        token: ownerToken,
        body: { name: "Alpha", adminName: "Asha", mobile: "9876500001", planId: null, shopUsers, accessUntil: "2099-01-01" },
      });
    expect((await edit(1)).status).toBe(409);
    expect((await edit(5)).status).toBe(200);
    expect((await addUser(adminToken, "U3", "9876500004")).status).toBe(201);
  });

  it("reset kills the old password and sessions, and the new link works once", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    const r = await post(`/owner/users/${u.id}/setup-link`);
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await login("9876500002")).status).toBe(401);
    expect((await completeSetup(r.json.setupToken)).status).toBe(200);
    expect((await completeSetup(r.json.setupToken)).status).toBe(400);
    expect((await login("9876500002")).status).toBe(200);
  });

  it("switch off, switch on, log out and remove", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    await post(`/owner/users/${u.id}/disable`);
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await post(`/owner/users/${u.id}/enable`)).status).toBe(200);
    expect((await login("9876500002")).status).toBe(200);
    await post(`/owner/users/${u.id}/logout`);
    expect((await call("DELETE", `/owner/users/${u.id}`, { token: ownerToken })).status).toBe(200);
    expect((await login("9876500002")).status).toBe(401);
  });

  it("owner login routes never touch the owner account", async () => {
    const o = await env.DB.prepare("SELECT id FROM users WHERE role = 'owner'").first<any>();
    for (const p of ["setup-link", "logout", "disable", "enable"]) {
      expect((await post(`/owner/users/${o.id}/${p}`)).status, p).toBe(404);
    }
    expect((await call("DELETE", `/owner/users/${o.id}`, { token: ownerToken })).status).toBe(404);
    expect((await call("GET", "/auth/me", { token: ownerToken })).status).toBe(200);
  });

  it("shop lists show only logins and device counts, never customer data", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    await login("9876500001");
    const s = (await call("GET", "/owner/shops", { token: ownerToken })).json.shops[0];
    expect(s.users[0].devices).toBe(2);
    expect(Object.keys(s.users[0]).sort()).toEqual(["devices", "id", "mobile", "name", "role", "status"]);
    expect(a.shopCode).toBe(s.shopCode);
  });
});
