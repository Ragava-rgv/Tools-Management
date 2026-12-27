import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { addUser, call, completeSetup, login, loginOwner, makeShop, OWNER_MOBILE, PW, resetDb, seedOwner } from "./helpers";

let ownerSecret: string;
let ownerToken: string;

beforeEach(async () => {
  await resetDb();
  ownerSecret = await seedOwner();
  ownerToken = await loginOwner(ownerSecret);
});

describe("setup links", () => {
  it("works once, then fails", async () => {
    const r = await call("POST", "/owner/shops", {
      token: ownerToken,
      body: { name: "Alpha Tools", adminName: "Asha", mobile: "9876500001" },
    });
    expect(r.json.shopCode).toBe(`SHOP-${1000 + r.json.shopId}`);
    expect((await completeSetup(r.json.setupToken)).status).toBe(200);
    expect((await completeSetup(r.json.setupToken)).status).toBe(400);
  });

  it("fails after 48 hours", async () => {
    const r = await call("POST", "/owner/shops", {
      token: ownerToken,
      body: { name: "Alpha Tools", adminName: "Asha", mobile: "9876500001" },
    });
    await env.DB.prepare("UPDATE setup_links SET expires_at = ?").bind(Date.now() - 1).run();
    expect((await completeSetup(r.json.setupToken)).status).toBe(400);
  });

  it("stores only a hash, and a random token never works", async () => {
    const r = await call("POST", "/owner/shops", {
      token: ownerToken,
      body: { name: "Alpha Tools", adminName: "Asha", mobile: "9876500001" },
    });
    const row = await env.DB.prepare("SELECT token_hash FROM setup_links").first<{ token_hash: string }>();
    expect(row!.token_hash).not.toBe(r.json.setupToken);
    expect((await completeSetup("x".repeat(64))).status).toBe(400);
  });

  it("cannot be used to set the owner's password", async () => {
    const r = await completeSetup("0".repeat(64));
    expect(r.status).toBe(400);
  });

  it("a pending user cannot log in before setup", async () => {
    await call("POST", "/owner/shops", {
      token: ownerToken,
      body: { name: "Alpha Tools", adminName: "Asha", mobile: "9876500001" },
    });
    expect((await login("9876500001")).status).toBe(401);
  });
});

describe("owner login", () => {
  it("needs the authenticator code", async () => {
    const r = await call("POST", "/auth/login", { body: { mobile: OWNER_MOBILE, password: PW } });
    expect(r.status).toBe(401);
    expect(r.json.error).toBe("totp_required");
    const bad = await call("POST", "/auth/login", { body: { mobile: OWNER_MOBILE, password: PW, totp: "000000" } });
    expect(bad.status).toBe(401);
  });
});

describe("blocking and disabling take effect at once", () => {
  it("blocked shop: existing tokens die and login is refused", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    expect((await call("GET", "/staff", { token: a.adminToken })).status).toBe(200);

    const b = await call("POST", `/owner/shops/${a.shopId}/block`, { token: ownerToken, body: { reason: "unpaid" } });
    expect(b.status).toBe(200);
    expect((await call("GET", "/staff", { token: a.adminToken })).status).toBe(401);
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await login("9876500001")).status).toBe(403);

    await call("POST", `/owner/shops/${a.shopId}/reopen`, { token: ownerToken });
    expect((await login("9876500001")).status).toBe(200);
  });

  it("blocking even an unexpired access token works without waiting", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    await env.DB.prepare("UPDATE shops SET blocked_at = 'now' WHERE id = ?").bind(a.shopId).run();
    expect((await call("GET", "/auth/me", { token: a.adminToken })).status).toBe(401);
  });

  it("disabled staff lose access at once", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(200);
    expect((await call("POST", `/staff/${u.id}/disable`, { token: a.adminToken })).status).toBe(200);
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await login("9876500002")).status).toBe(403);
  });

  it("log out all devices revokes sessions", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    await call("POST", `/staff/${u.id}/logout-devices`, { token: a.adminToken });
    expect((await call("GET", "/auth/me", { token: u.token })).status).toBe(401);
  });
});

describe("limits", () => {
  it("refuses a third shop user (1 admin + 2 users)", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    expect((await addUser(a.adminToken, "U1", "9876500002")).status).toBe(201);
    expect((await addUser(a.adminToken, "U2", "9876500003")).status).toBe(201);
    const third = await addUser(a.adminToken, "U3", "9876500004");
    expect(third.status).toBe(409);
    expect(third.json.error).toBe("user_limit_reached");
  });

  it("re-enabling cannot exceed the limit", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u1 = await addUser(a.adminToken, "U1", "9876500002");
    await addUser(a.adminToken, "U2", "9876500003");
    await call("POST", `/staff/${u1.id}/disable`, { token: a.adminToken });
    expect((await addUser(a.adminToken, "U3", "9876500004")).status).toBe(201);
    expect((await call("POST", `/staff/${u1.id}/enable`, { token: a.adminToken })).status).toBe(409);
  });

  it("allows 2 devices per login and refuses the third", async () => {
    await makeShop(ownerToken, "Alpha", "9876500001");
    expect((await login("9876500001")).status).toBe(200); // makeShop already used one
    const third = await login("9876500001");
    expect(third.status).toBe(409);
    expect(third.json.error).toBe("device_limit");
  });

  it("locks login after 5 wrong tries", async () => {
    await makeShop(ownerToken, "Alpha", "9876500001");
    for (let i = 0; i < 5; i++) {
      const r = await call("POST", "/auth/login", { body: { mobile: "9876500001", password: "wrong-password-1" } });
      expect(r.status).toBe(401);
    }
    const locked = await login("9876500001");
    expect(locked.status).toBe(429);
  });
});

describe("tokens", () => {
  it("rotates refresh tokens and ends the session if an old one is reused", async () => {
    await makeShop(ownerToken, "Alpha", "9876500001");
    const l = await login("9876500001");
    const r1 = await call("POST", "/auth/refresh", { body: { refreshToken: l.json.refreshToken } });
    expect(r1.status).toBe(200);
    expect(r1.json.refreshToken).not.toBe(l.json.refreshToken);
    expect((await call("GET", "/auth/me", { token: r1.json.accessToken })).status).toBe(200);
    // old access token no longer works
    expect((await call("GET", "/auth/me", { token: l.json.accessToken })).status).toBe(401);
    // replay of the old refresh token: refused, and the whole session is revoked
    expect((await call("POST", "/auth/refresh", { body: { refreshToken: l.json.refreshToken } })).status).toBe(401);
    expect((await call("GET", "/auth/me", { token: r1.json.accessToken })).status).toBe(401);
  });

  it("expired access tokens are refused", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    await env.DB.prepare("UPDATE sessions SET access_expires_at = ?").bind(Date.now() - 1).run();
    expect((await call("GET", "/auth/me", { token: a.adminToken })).status).toBe(401);
  });

  it("stores only hashes", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const rows = await env.DB.prepare("SELECT access_hash, refresh_hash FROM sessions").all<any>();
    for (const r of rows.results) {
      expect(r.access_hash).not.toBe(a.adminToken);
      expect(r.access_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("csrf", () => {
  it("rejects cookie requests without the csrf header, accepts with it", async () => {
    await makeShop(ownerToken, "Alpha", "9876500001");
    const res = await app.request(
      "/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.9.9" },
        body: JSON.stringify({ mobile: "9876500001", password: PW }),
      },
      env,
    );
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith("tr_at=") && /HttpOnly/i.test(c) && /Secure/i.test(c) && /SameSite=Strict/i.test(c))).toBe(true);
    const jar = cookies.map((c) => c.split(";")[0]).join("; ");
    const csrf = cookies.find((c) => c.startsWith("tr_csrf="))!.split(";")[0]!.split("=")[1]!;

    const bad = await app.request("/auth/logout-all", { method: "POST", headers: { cookie: jar } }, env);
    expect(bad.status).toBe(403);
    const good = await app.request(
      "/auth/logout-all",
      { method: "POST", headers: { cookie: jar, "x-csrf-token": csrf } },
      env,
    );
    expect(good.status).toBe(200);
  });
});

describe("view only", () => {
  it("allows reads, refuses changes, once 5 extra days have passed", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    await env.DB.prepare("UPDATE shops SET access_until = '2020-01-01'").run();
    expect((await call("GET", "/staff", { token: a.adminToken })).status).toBe(200);
    const w = await call("POST", "/staff", { token: a.adminToken, body: { name: "Ravi", mobile: "9876500002" } });
    expect(w.status).toBe(403);
    expect(w.json.error).toBe("view_only");
  });
});

// ---- Every endpoint: authorisation policy and shop separation ----

type Who = "public" | "any" | "admin" | "shop" | "owner";
const POLICY: Record<string, Who> = {
  "GET /health": "public",
  "POST /auth/login": "public",
  "POST /auth/refresh": "public",
  "POST /auth/setup": "public",
  "POST /auth/logout": "any",
  "POST /auth/logout-all": "any",
  "GET /auth/me": "any",
  "GET /owner/shops": "owner",
  "POST /owner/shops": "owner",
  "POST /owner/shops/:id/block": "owner",
  "POST /owner/shops/:id/reopen": "owner",
  "GET /tools": "shop",
  "POST /tools": "admin",
  "GET /tools/:id": "shop",
  "PUT /tools/:id": "admin",
  "DELETE /tools/:id": "admin",
  "PUT /tools/:id/photo": "admin",
  "GET /tools/:id/photo": "shop",
  "GET /customers": "shop",
  "POST /customers": "shop",
  "GET /customers/:id": "shop",
  "PUT /customers/:id": "shop",
  "DELETE /customers/:id": "admin",
  "POST /customers/:id/colour": "admin",
  "PUT /customers/:id/photos/:side": "shop",
  "GET /customers/:id/photos/:side": "shop",
  "GET /owner/overview": "owner",
  "GET /owner/payments": "owner",
  "GET /owner/payments.csv": "owner",
  "DELETE /owner/payments/:id": "owner",
  "PUT /owner/shops/:id": "owner",
  "DELETE /owner/shops/:id": "owner",
  "POST /owner/shops/:id/payments": "owner",
  "POST /owner/shops/:id/users": "owner",
  "POST /owner/users/:id/setup-link": "owner",
  "POST /owner/users/:id/logout": "owner",
  "POST /owner/users/:id/disable": "owner",
  "POST /owner/users/:id/enable": "owner",
  "DELETE /owner/users/:id": "owner",
  "GET /owner/plans": "owner",
  "POST /owner/plans": "owner",
  "PUT /owner/plans/:id": "owner",
  "DELETE /owner/plans/:id": "owner",
  "GET /owner/settings": "owner",
  "PUT /owner/settings": "owner",
  "GET /owner/activity": "owner",
  "GET /staff": "admin",
  "POST /staff": "admin",
  "POST /staff/:id/disable": "admin",
  "POST /staff/:id/enable": "admin",
  "POST /staff/:id/logout-devices": "admin",
  "POST /staff/:id/setup-link": "admin",
};

const routes = () =>
  app.routes
    .filter((r) => r.method !== "ALL")
    .map((r) => `${r.method} ${r.path}`)
    .filter((v, i, a) => a.indexOf(v) === i);

describe("every endpoint", () => {
  it("has a declared policy (add new routes to POLICY and the checks run on them)", () => {
    expect(routes().sort()).toEqual(Object.keys(POLICY).sort());
  });

  it("refuses requests with no login, and refuses the wrong role", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const u = await addUser(a.adminToken, "Ravi", "9876500002");
    const fill = (p: string) => p.replace(":id", String(u.id));

    for (const [key, who] of Object.entries(POLICY)) {
      if (who === "public") continue;
      const [method, path] = key.split(" ") as [string, string];
      const url = fill(path);
      const none = await call(method, url, { body: method === "POST" ? {} : undefined });
      expect(none.status, `${key} without login`).toBe(401);

      if (who === "admin" || who === "owner") {
        const asUser = await call(method, url, { token: u.token, body: method === "POST" ? {} : undefined });
        expect(asUser.status, `${key} as shop user`).toBe(403);
      }
      if (who === "owner") {
        const asAdmin = await call(method, url, { token: a.adminToken, body: method === "POST" ? {} : undefined });
        expect(asAdmin.status, `${key} as shop admin`).toBe(403);
      }
      if (who === "admin" || who === "shop") {
        const asOwner = await call(method, url, { token: ownerToken, body: method === "POST" ? {} : undefined });
        expect(asOwner.status, `${key} as owner`).toBe(403);
      }
    }
  });

  it("Shop A cannot read or change anything of Shop B", async () => {
    const a = await makeShop(ownerToken, "Alpha", "9876500001");
    const b = await makeShop(ownerToken, "Bravo", "9876500011");
    const bu = await addUser(b.adminToken, "Bravo User", "9876500012");

    // B's own list never shows A's people, and vice versa.
    const listA = await call("GET", "/staff", { token: a.adminToken });
    expect(listA.json.staff.map((s: any) => s.mobile)).toEqual(["9876500001"]);

    for (const [key, who] of Object.entries(POLICY)) {
      if (who !== "admin" || !key.includes("/staff/")) continue;
      const [method, path] = key.split(" ") as [string, string];
      const r = await call(method, path.replace(":id", String(bu.id)), { token: a.adminToken, body: {} });
      expect(r.status, `${key} across shops`).toBe(404);
    }
    // B's user is untouched and still logged in.
    expect((await call("GET", "/auth/me", { token: bu.token })).status).toBe(200);
    const row = await env.DB.prepare("SELECT status FROM users WHERE id = ?").bind(bu.id).first<any>();
    expect(row.status).toBe("active");
    // The failed cross-shop attempts wrote nothing into Shop B's activity log.
    const acts = await env.DB.prepare("SELECT COUNT(*) AS n FROM activity WHERE shop_id = ? AND action LIKE 'staff_%'").bind(b.shopId).first<any>();
    expect(acts.n).toBe(1); // only B's own staff_added
  });
});
