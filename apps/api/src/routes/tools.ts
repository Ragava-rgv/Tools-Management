import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { toolSchema, type UnitState } from "@tr/shared";
import { getDb, schema } from "../db";
import { shopData } from "../db/scoped";
import { toolData, ToolError } from "../db/shop-tools";
import { photoResponse, readJpeg } from "../lib/photos";
import { requireAuth, requireRole } from "../middleware";
import type { AppEnv } from "../types";

type ToolRow = typeof schema.tools.$inferSelect;
type UnitRow = typeof schema.units.$inferSelect;

/**
 * What a user may see. Purchase prices and repair cost are only for the shop admin:
 * for a shop user the fields are left out of the response completely.
 */
export function toolView(t: ToolRow, us: UnitRow[], admin: boolean) {
  const counts: Record<UnitState | "total", number> = { available: 0, held: 0, on_rent: 0, repair: 0, lost: 0, total: us.length };
  for (const u of us) counts[u.state]++;
  return {
    id: t.id,
    name: t.name,
    brand: t.brand,
    category: t.category,
    description: t.description,
    art: t.art,
    ratePaise: t.ratePaise,
    usualDepositPaise: t.usualDepositPaise,
    lowStock: t.lowStock,
    hasPhoto: !!t.photoKey,
    counts,
    lowStockNow: counts.available <= t.lowStock,
    units: us.map((u) => ({
      id: u.id,
      code: u.code,
      state: u.state,
      ...(admin ? { purchasePricePaise: u.purchasePricePaise } : {}),
    })),
    ...(admin ? { repairCostPaise: t.repairCostPaise } : {}),
  };
}

export const tools = new Hono<AppEnv>();
tools.use("*", requireAuth, requireRole("admin", "user"));

const idOf = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HTTPException(400, { message: "invalid_input" });
  return n;
};
const adminOnly = requireRole("admin");

tools.get("/", async (c) => {
  const a = c.get("auth");
  const data = toolData(getDb(c.env.DB), a.shopId!);
  const page = await data.list({
    q: c.req.query("q"),
    category: c.req.query("category") || undefined,
    offset: Math.max(0, Number(c.req.query("offset")) || 0),
  });
  const us = await data.unitsFor(page.tools.map((t) => t.id));
  return c.json({
    tools: page.tools.map((t) => toolView(t, us.filter((u) => u.toolId === t.id), a.role === "admin")),
    more: page.more,
    categories: await data.categories(),
  });
});

tools.get("/:id", async (c) => {
  const a = c.get("auth");
  const data = toolData(getDb(c.env.DB), a.shopId!);
  const t = await data.get(idOf(c.req.param("id")));
  if (!t) throw new HTTPException(404, { message: "not_found" });
  return c.json({ tool: toolView(t, await data.unitsFor([t.id]), a.role === "admin") });
});

async function parse(c: any) {
  const p = toolSchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) throw new HTTPException(400, { message: "invalid_input" });
  return p.data;
}
const toolErr = (e: unknown): never => {
  if (e instanceof ToolError) {
    const status = e.code === "invalid_input" ? 400 : 409;
    throw new HTTPException(status, { message: e.detail ? `${e.code}:${e.detail}` : e.code });
  }
  throw e;
};

tools.post("/", adminOnly, async (c) => {
  const a = c.get("auth");
  const input = await parse(c);
  const db = getDb(c.env.DB);
  const id = await toolData(db, a.shopId!).create(input).catch(toolErr);
  await shopData(db, a.shopId!).log(a.userId, "tool_added", String(id));
  return c.json({ id }, 201);
});

tools.put("/:id", adminOnly, async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const input = await parse(c);
  const db = getDb(c.env.DB);
  const ok = await toolData(db, a.shopId!).update(id, input).catch(toolErr);
  if (!ok) throw new HTTPException(404, { message: "not_found" });
  await shopData(db, a.shopId!).log(a.userId, "tool_edited", String(id));
  return c.json({ ok: true });
});

tools.delete("/:id", adminOnly, async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const db = getDb(c.env.DB);
  const r = await toolData(db, a.shopId!).remove(id).catch(toolErr);
  if (!r) throw new HTTPException(404, { message: "not_found" });
  if (r.photoKey) await c.env.PHOTOS.delete(r.photoKey);
  await shopData(db, a.shopId!).log(a.userId, "tool_deleted", String(id));
  return c.json({ ok: true });
});

// Tool pictures. Same shop only, any logged-in shop role.
tools.put("/:id/photo", adminOnly, async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const data = toolData(getDb(c.env.DB), a.shopId!);
  const t = await data.get(id);
  if (!t) throw new HTTPException(404, { message: "not_found" });
  const body = await readJpeg(c);
  const key = `shops/${a.shopId}/tools/${id}-${crypto.randomUUID()}.jpg`;
  await c.env.PHOTOS.put(key, body, { httpMetadata: { contentType: "image/jpeg" } });
  await data.setPhotoKey(id, key);
  if (t.photoKey) await c.env.PHOTOS.delete(t.photoKey);
  return c.json({ ok: true });
});

tools.get("/:id/photo", async (c) => {
  const a = c.get("auth");
  const t = await toolData(getDb(c.env.DB), a.shopId!).get(idOf(c.req.param("id")));
  const obj = t?.photoKey ? await c.env.PHOTOS.get(t.photoKey) : null;
  if (!obj) throw new HTTPException(404, { message: "not_found" });
  return photoResponse(obj);
});
