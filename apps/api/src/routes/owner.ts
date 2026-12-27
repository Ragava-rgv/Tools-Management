import { and, desc, eq, isNull, like, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z, type ZodType } from "zod";
import {
  addDays,
  addMonths,
  extendAccess,
  istDate,
  newShopSchema,
  newStaffSchema,
  paymentSchema,
  planSchema,
  reasonSchema,
  settingsSchema,
  shopEditSchema,
  shopStatus,
} from "@tr/shared";
import { getDb, schema, type Db } from "../db";
import { shopData } from "../db/scoped";
import { createSetupLink } from "../lib/links";
import { revokeAllForUser } from "../lib/session";
import { getSettings, putSettings } from "../lib/settings";
import { requireAuth, requireRole } from "../middleware";
import type { AppEnv } from "../types";

const { shops, users, plans, sessions, subscriptionPayments: pays, activity } = schema;

/** Product owner only. Never exposes customers, ID photos or rentals. */
export const owner = new Hono<AppEnv>();
owner.use("*", requireAuth, requireRole("owner"));

type C = Context<AppEnv>;
const bad = (m = "invalid_input", s: 400 | 404 | 409 = 400) => new HTTPException(s, { message: m });
async function body<T>(c: C, schema: ZodType<T>): Promise<T> {
  const p = schema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) throw bad();
  return p.data;
}
const idOf = (c: C, name = "id") => {
  const n = Number(c.req.param(name));
  if (!Number.isInteger(n) || n <= 0) throw bad();
  return n;
};
const log = (db: Db, ownerId: number, action: string, shopId: number | null, record?: string) =>
  db.insert(activity).values({ shopId, userId: ownerId, action, record });

// ---------- shops ----------

async function shopViews(db: Db, only?: number) {
  const settings = await getSettings(db);
  const today = istDate();
  const rows = await db
    .select({ shop: shops, planName: plans.name })
    .from(shops)
    .leftJoin(plans, eq(plans.id, shops.planId))
    .where(only ? eq(shops.id, only) : undefined)
    .orderBy(desc(shops.id));
  const members = await db
    .select({ id: users.id, shopId: users.shopId, name: users.name, mobile: users.mobile, role: users.role, status: users.status })
    .from(users)
    .where(only ? eq(users.shopId, only) : sql`${users.shopId} IS NOT NULL`);
  const dev = await db
    .select({ userId: sessions.userId, n: sql<number>`count(*)` })
    .from(sessions)
    .where(and(isNull(sessions.revokedAt), sql`${sessions.expiresAt} > ${Date.now()}`))
    .groupBy(sessions.userId);
  const devices = new Map(dev.map((d) => [d.userId, d.n]));
  return rows.map(({ shop: s, planName }) => ({
    id: s.id,
    shopCode: s.shopCode,
    name: s.name,
    city: s.city,
    gstNumber: s.gstNumber,
    planId: s.planId,
    planName,
    shopUsers: s.userLimit - 1,
    accessUntil: s.accessUntil,
    isTrial: s.isTrial,
    blockedAt: s.blockedAt,
    blockReason: s.blockReason,
    createdAt: s.createdAt,
    status: shopStatus(s, today, settings.graceDays),
    users: members
      .filter((m) => m.shopId === s.id)
      .map((m) => ({ id: m.id, name: m.name, mobile: m.mobile, role: m.role, status: m.status, devices: devices.get(m.id) ?? 0 })),
  }));
}

owner.get("/shops", async (c) => c.json({ shops: await shopViews(getDb(c.env.DB)) }));

owner.post("/shops", async (c) => {
  const p = await body(c, newShopSchema);
  const db = getDb(c.env.DB);
  const settings = await getSettings(db);
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, p.mobile));
  if (taken) throw bad("mobile_in_use", 409);
  const [plan] = p.planId ? await db.select().from(plans).where(eq(plans.id, p.planId)) : [];
  if (p.planId && !plan) throw bad();
  const userLimit = (p.shopUsers ?? (plan ? plan.userLimit - 1 : 2)) + 1;

  const [shop] = await db
    .insert(shops)
    .values({
      shopCode: `tmp-${crypto.randomUUID()}`,
      name: p.name,
      city: p.city,
      gstNumber: p.gstNumber,
      planId: plan?.id,
      userLimit,
      accessUntil: addDays(istDate(), p.trialDays ?? settings.trialDays),
      isTrial: true,
    })
    .returning();
  const shopCode = `SHOP-${1000 + shop!.id}`;
  await db.update(shops).set({ shopCode }).where(eq(shops.id, shop!.id));
  const [admin] = await db
    .insert(users)
    .values({ shopId: shop!.id, role: "admin", name: p.adminName, mobile: p.mobile, status: "pending" })
    .returning();
  const token = await createSetupLink(db, admin!.id);
  await log(db, c.get("auth").userId, "shop_created", shop!.id, shopCode);
  return c.json({ shopId: shop!.id, shopCode, adminId: admin!.id, setupToken: token }, 201);
});

owner.put("/shops/:id", async (c) => {
  const id = idOf(c);
  const p = await body(c, shopEditSchema);
  const db = getDb(c.env.DB);
  const [shop] = await db.select().from(shops).where(eq(shops.id, id));
  if (!shop) throw bad("not_found", 404);
  const [admin] = await db.select().from(users).where(and(eq(users.shopId, id), eq(users.role, "admin")));
  const [other] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, p.mobile));
  if (other && other.id !== admin?.id) throw bad("mobile_in_use", 409);
  if (p.planId) {
    const [pl] = await db.select({ id: plans.id }).from(plans).where(eq(plans.id, p.planId));
    if (!pl) throw bad();
  }
  const [cnt] = await db
    .select({ n: sql<number>`count(*)` })
    .from(users)
    .where(and(eq(users.shopId, id), eq(users.role, "user"), sql`${users.status} != 'disabled'`));
  if ((cnt?.n ?? 0) > p.shopUsers) throw bad("below_current_users", 409);

  await db
    .update(shops)
    .set({
      name: p.name,
      city: p.city ?? null,
      gstNumber: p.gstNumber ?? null,
      planId: p.planId,
      userLimit: p.shopUsers + 1,
      accessUntil: p.accessUntil,
    })
    .where(eq(shops.id, id));
  if (admin) await db.update(users).set({ name: p.adminName, mobile: p.mobile }).where(eq(users.id, admin.id));
  await log(db, c.get("auth").userId, "shop_edited", id);
  return c.json({ shop: (await shopViews(db, id))[0] });
});

owner.post("/shops/:id/block", async (c) => {
  const id = idOf(c);
  const { reason } = await body(c, reasonSchema);
  const db = getDb(c.env.DB);
  const r = await db
    .update(shops)
    .set({ blockedAt: new Date().toISOString(), blockReason: reason })
    .where(eq(shops.id, id))
    .returning({ id: shops.id });
  if (r.length !== 1) throw bad("not_found", 404);
  const members = await db.select({ id: users.id }).from(users).where(eq(users.shopId, id));
  for (const m of members) await revokeAllForUser(db, m.id); // all logins stop at once
  await log(db, c.get("auth").userId, "shop_blocked", id, reason);
  return c.json({ ok: true });
});

owner.post("/shops/:id/reopen", async (c) => {
  const id = idOf(c);
  const db = getDb(c.env.DB);
  const r = await db
    .update(shops)
    .set({ blockedAt: null, blockReason: null })
    .where(eq(shops.id, id))
    .returning({ id: shops.id });
  if (r.length !== 1) throw bad("not_found", 404);
  await log(db, c.get("auth").userId, "shop_reopened", id);
  return c.json({ ok: true });
});

/** Deletes the shop and its logins. Payment history stays. The owner must type the Shop ID. */
owner.delete("/shops/:id", async (c) => {
  const id = idOf(c);
  const { confirm } = await body(c, z.object({ confirm: z.string() }));
  const db = getDb(c.env.DB);
  const [shop] = await db.select().from(shops).where(eq(shops.id, id));
  if (!shop) throw bad("not_found", 404);
  if (confirm.trim().toUpperCase() !== shop.shopCode) throw bad("confirm_mismatch");
  // Add every new shop table here as later phases create them.
  const d1 = c.env.DB;
  await d1.batch([
    d1.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE shop_id = ?)").bind(id),
    d1.prepare("DELETE FROM setup_links WHERE user_id IN (SELECT id FROM users WHERE shop_id = ?)").bind(id),
    d1.prepare("DELETE FROM users WHERE shop_id = ?").bind(id),
    d1.prepare("DELETE FROM activity WHERE shop_id = ?").bind(id),
    d1.prepare("DELETE FROM shops WHERE id = ?").bind(id),
  ]);
  await log(db, c.get("auth").userId, "shop_deleted", null, shop.shopCode);
  return c.json({ ok: true });
});

// ---------- logins ----------

async function shopLogin(c: C) {
  const id = idOf(c);
  const db = getDb(c.env.DB);
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u || u.shopId == null) throw bad("not_found", 404); // never touches the owner or missing users
  return { db, u, shopId: u.shopId };
}

owner.post("/shops/:id/users", async (c) => {
  const id = idOf(c);
  const p = await body(c, newStaffSchema);
  const db = getDb(c.env.DB);
  const [shop] = await db.select({ id: shops.id }).from(shops).where(eq(shops.id, id));
  if (!shop) throw bad("not_found", 404);
  let uid: number | null;
  try {
    uid = await shopData(db, id).addStaff(p.name, p.mobile);
  } catch {
    throw bad("mobile_in_use", 409);
  }
  if (uid == null) throw bad("user_limit_reached", 409);
  const token = await createSetupLink(db, uid);
  await log(db, c.get("auth").userId, "user_added", id, String(uid));
  return c.json({ id: uid, setupToken: token }, 201);
});

/** New setup link, or password reset. The old password stops working and all devices are logged out. */
owner.post("/users/:id/setup-link", async (c) => {
  const { db, u, shopId } = await shopLogin(c);
  await revokeAllForUser(db, u.id);
  await db
    .update(users)
    .set({ passwordHash: null, status: u.status === "disabled" ? "disabled" : "pending" })
    .where(eq(users.id, u.id));
  const token = await createSetupLink(db, u.id);
  await log(db, c.get("auth").userId, "user_reset", shopId, String(u.id));
  return c.json({ setupToken: token });
});

owner.post("/users/:id/logout", async (c) => {
  const { db, u, shopId } = await shopLogin(c);
  await revokeAllForUser(db, u.id);
  await log(db, c.get("auth").userId, "user_logged_out", shopId, String(u.id));
  return c.json({ ok: true });
});

owner.post("/users/:id/disable", async (c) => {
  const { db, u, shopId } = await shopLogin(c);
  if (u.role !== "user") throw bad("not_found", 404);
  await db.update(users).set({ status: "disabled" }).where(eq(users.id, u.id));
  await revokeAllForUser(db, u.id);
  await log(db, c.get("auth").userId, "user_disabled", shopId, String(u.id));
  return c.json({ ok: true });
});

owner.post("/users/:id/enable", async (c) => {
  const { db, u, shopId } = await shopLogin(c);
  if (u.role !== "user") throw bad("not_found", 404);
  if (!(await shopData(db, shopId).enableStaff(u.id))) throw bad("user_limit_reached", 409);
  await log(db, c.get("auth").userId, "user_enabled", shopId, String(u.id));
  return c.json({ ok: true });
});

owner.delete("/users/:id", async (c) => {
  const { db, u, shopId } = await shopLogin(c);
  if (u.role !== "user") throw bad("not_found", 404);
  const d1 = c.env.DB;
  await d1.batch([
    d1.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
    d1.prepare("DELETE FROM setup_links WHERE user_id = ?").bind(u.id),
    d1.prepare("DELETE FROM users WHERE id = ?").bind(u.id),
  ]);
  await log(db, c.get("auth").userId, "user_removed", shopId, u.name);
  return c.json({ ok: true });
});

// ---------- payments ----------

owner.post("/shops/:id/payments", async (c) => {
  const id = idOf(c);
  const p = await body(c, paymentSchema);
  const db = getDb(c.env.DB);
  const today = istDate();
  if (p.paidOn > today) throw bad("future_date");
  const [shop] = await db.select().from(shops).where(eq(shops.id, id));
  if (!shop) throw bad("not_found", 404);
  const [plan] = p.planId ? await db.select().from(plans).where(eq(plans.id, p.planId)) : [];
  if (p.planId && !plan) throw bad();

  const insert = db.insert(pays).values({
    shopId: id,
    shopCode: shop.shopCode,
    shopName: shop.name,
    kind: plan ? "plan" : "setup",
    planName: plan?.name,
    periods: plan ? p.count : 1,
    amountPaise: p.amountPaise,
    method: p.method,
    reference: p.reference,
    paidOn: p.paidOn,
  });
  if (!plan) {
    await insert; // a setup fee never changes the date
    return c.json({ accessUntil: shop.accessUntil });
  }
  const accessUntil = extendAccess(shop.accessUntil, today, plan.months * p.count);
  await db.batch([
    insert,
    db.update(shops).set({ accessUntil, planId: plan.id, isTrial: false }).where(eq(shops.id, id)),
  ]);
  await log(db, c.get("auth").userId, "payment_recorded", id, String(p.amountPaise));
  return c.json({ accessUntil });
});

const PAGE = 50;
owner.get("/payments", async (c) => {
  const db = getDb(c.env.DB);
  const q = (c.req.query("q") ?? "").trim();
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);
  const where = q ? or(like(pays.shopName, `%${q}%`), like(pays.shopCode, `%${q}%`)) : undefined;
  const rows = await db
    .select()
    .from(pays)
    .where(where)
    .orderBy(desc(pays.paidOn), desc(pays.id))
    .limit(PAGE + 1)
    .offset(offset);
  return c.json({ payments: rows.slice(0, PAGE), more: rows.length > PAGE });
});

const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; // stops spreadsheet formulas
  return `"${s.replace(/"/g, '""')}"`;
};
owner.get("/payments.csv", async (c) => {
  const rows = await getDb(c.env.DB).select().from(pays).orderBy(desc(pays.paidOn), desc(pays.id));
  const head = ["Date", "Shop ID", "Shop", "For", "Amount (INR)", "Paid by", "Reference"];
  const lines = rows.map((r) =>
    [r.paidOn, r.shopCode, r.shopName, r.kind === "plan" ? `${r.planName} plan` : "Setup fee", (r.amountPaise / 100).toFixed(2), r.method, r.reference]
      .map(csvCell)
      .join(","),
  );
  return new Response("\ufeff" + [head.map(csvCell).join(","), ...lines].join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="payments.csv"' },
  });
});

owner.delete("/payments/:id", async (c) => {
  const id = idOf(c);
  const db = getDb(c.env.DB);
  const r = await db.delete(pays).where(eq(pays.id, id)).returning({ id: pays.id, shopId: pays.shopId });
  if (r.length !== 1) throw bad("not_found", 404);
  // The shop's access date is not changed. The owner fixes it by editing the shop.
  await log(db, c.get("auth").userId, "payment_removed", r[0]!.shopId, String(id));
  return c.json({ ok: true });
});

// ---------- overview ----------

owner.get("/overview", async (c) => {
  const db = getDb(c.env.DB);
  const today = istDate();
  const month = today.slice(0, 7);
  const first = addMonths(`${month}-01`, -5);
  const views = await shopViews(db);
  const planRows = await db.select().from(plans);
  const byMonth = await db
    .select({ m: sql<string>`substr(${pays.paidOn}, 1, 7)`, total: sql<number>`sum(${pays.amountPaise})` })
    .from(pays)
    .where(sql`${pays.paidOn} >= ${first}`)
    .groupBy(sql`substr(${pays.paidOn}, 1, 7)`);
  const got = new Map(byMonth.map((r) => [r.m, r.total]));
  const months = [...Array(6)].map((_, i) => addMonths(`${month}-01`, i - 5).slice(0, 7));
  const counts: Record<string, number> = { active: 0, trial: 0, soon: 0, grace: 0, view: 0, blocked: 0 };
  let monthly = 0;
  for (const s of views) {
    counts[s.status] = (counts[s.status] ?? 0) + 1;
    const pl = planRows.find((p) => p.id === s.planId);
    if (!s.isTrial && pl && ["active", "soon", "grace"].includes(s.status)) monthly += pl.pricePaise / pl.months;
  }
  const settings = await getSettings(db);
  return c.json({
    counts,
    months: months.map((m) => ({ month: m, paise: got.get(m) ?? 0 })),
    receivedThisMonth: got.get(month) ?? 0,
    monthlyFromShops: Math.round(monthly),
    runningCostPaise: settings.runningCostPaise,
  });
});

// ---------- plans and settings ----------

const planView = (p: typeof plans.$inferSelect) => ({
  id: p.id,
  name: p.name,
  pricePaise: p.pricePaise,
  months: p.months,
  shopUsers: p.userLimit - 1,
  deviceLimit: p.deviceLimit,
});

owner.get("/plans", async (c) => {
  const db = getDb(c.env.DB);
  const rows = await db.select().from(plans).orderBy(plans.id);
  const used = await db.select({ planId: shops.planId, n: sql<number>`count(*)` }).from(shops).groupBy(shops.planId);
  return c.json({ plans: rows.map((p) => ({ ...planView(p), shops: used.find((u) => u.planId === p.id)?.n ?? 0 })) });
});

owner.post("/plans", async (c) => {
  const p = await body(c, planSchema);
  const [row] = await getDb(c.env.DB)
    .insert(plans)
    .values({ name: p.name, pricePaise: p.pricePaise, months: p.months, userLimit: p.shopUsers + 1, deviceLimit: p.deviceLimit })
    .returning();
  return c.json({ plan: planView(row!) }, 201);
});

owner.put("/plans/:id", async (c) => {
  const id = idOf(c);
  const p = await body(c, planSchema);
  const [row] = await getDb(c.env.DB)
    .update(plans)
    .set({ name: p.name, pricePaise: p.pricePaise, months: p.months, userLimit: p.shopUsers + 1, deviceLimit: p.deviceLimit })
    .where(eq(plans.id, id))
    .returning();
  if (!row) throw bad("not_found", 404);
  return c.json({ plan: planView(row) }); // existing shops keep their own user limit
});

owner.delete("/plans/:id", async (c) => {
  const id = idOf(c);
  const db = getDb(c.env.DB);
  const [used] = await db.select({ n: sql<number>`count(*)` }).from(shops).where(eq(shops.planId, id));
  if ((used?.n ?? 0) > 0) throw bad("plan_in_use", 409);
  const r = await db.delete(plans).where(eq(plans.id, id)).returning({ id: plans.id });
  if (r.length !== 1) throw bad("not_found", 404);
  return c.json({ ok: true });
});

owner.get("/settings", async (c) => c.json({ settings: await getSettings(getDb(c.env.DB)) }));
owner.put("/settings", async (c) => {
  const s = await body(c, settingsSchema);
  await putSettings(getDb(c.env.DB), s);
  return c.json({ settings: s });
});

owner.get("/activity", async (c) => {
  const rows = await getDb(c.env.DB)
    .select()
    .from(activity)
    .orderBy(desc(activity.id))
    .limit(60);
  return c.json({ activity: rows });
});
