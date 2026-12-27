import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { addDays, istDate, newShopSchema } from "@tr/shared";
import { getDb, schema } from "../db";
import { createSetupLink } from "../lib/links";
import { revokeAllForUser } from "../lib/session";
import { requireAuth, requireRole } from "../middleware";
import type { AppEnv } from "../types";
import { z } from "zod";

const { shops, users } = schema;

/** Product owner only. Never exposes customers, ID photos or rentals. */
export const owner = new Hono<AppEnv>();
owner.use("*", requireAuth, requireRole("owner"));

owner.get("/shops", async (c) => {
  const rows = await getDb(c.env.DB).select().from(shops);
  return c.json({ shops: rows });
});

owner.post("/shops", async (c) => {
  const parsed = newShopSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "invalid_input" });
  const p = parsed.data;
  const db = getDb(c.env.DB);

  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, p.mobile));
  if (taken) throw new HTTPException(409, { message: "mobile_in_use" });

  const [shop] = await db
    .insert(shops)
    .values({
      shopCode: `tmp-${crypto.randomUUID()}`,
      name: p.name,
      city: p.city,
      gstNumber: p.gstNumber,
      planId: p.planId,
      accessUntil: addDays(istDate(), p.trialDays),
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
  return c.json({ shopId: shop!.id, shopCode, adminId: admin!.id, setupToken: token }, 201);
});

const reasonSchema = z.object({ reason: z.string().min(3).max(300) });

owner.post("/shops/:id/block", async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = reasonSchema.safeParse(await c.req.json().catch(() => null));
  if (!Number.isInteger(id) || !parsed.success) throw new HTTPException(400, { message: "invalid_input" });
  const db = getDb(c.env.DB);
  const r = await db
    .update(shops)
    .set({ blockedAt: new Date().toISOString(), blockReason: parsed.data.reason })
    .where(eq(shops.id, id))
    .returning({ id: shops.id });
  if (r.length !== 1) throw new HTTPException(404, { message: "not_found" });
  const members = await db.select({ id: users.id }).from(users).where(eq(users.shopId, id));
  for (const m of members) await revokeAllForUser(db, m.id); // all logins stop at once
  return c.json({ ok: true });
});

owner.post("/shops/:id/reopen", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) throw new HTTPException(400, { message: "invalid_input" });
  const r = await getDb(c.env.DB)
    .update(shops)
    .set({ blockedAt: null, blockReason: null })
    .where(eq(shops.id, id))
    .returning({ id: shops.id });
  if (r.length !== 1) throw new HTTPException(404, { message: "not_found" });
  return c.json({ ok: true });
});
