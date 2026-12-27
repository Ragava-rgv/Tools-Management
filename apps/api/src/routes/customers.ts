import { Hono } from "hono";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { COLOUR_LABEL, colourOverrideSchema, customerColour, customerSchema, maskId, normalizeId, NO_HISTORY } from "@tr/shared";
import { getDb, schema } from "../db";
import { customerData } from "../db/shop-customers";
import { shopData } from "../db/scoped";
import { customerStats } from "../lib/customer-stats";
import { photoResponse, readJpeg } from "../lib/photos";
import { requireAuth, requireRole } from "../middleware";
import type { AppEnv } from "../types";

type Row = typeof schema.customers.$inferSelect;

const colourOf = (c: Row, stats = NO_HISTORY) =>
  customerColour(stats, { colour: c.colourOverride, reason: c.overrideReason });

/** Full ID numbers never leave the server. Lists and details show the masked form. */
async function view(c: Row, shopId: number) {
  const stats = (await customerStats(shopId, [c.id])).get(c.id) ?? NO_HISTORY;
  const col = colourOf(c, stats);
  return {
    id: c.id, name: c.name, mobile: c.mobile, altMobile: c.altMobile, idType: c.idType,
    idMasked: maskId(c.idType, c.idNumber), hasFront: !!c.frontKey, hasBack: !!c.backKey,
    address: c.address, workSite: c.workSite, referencePerson: c.referencePerson, note: c.note,
    colour: col.colour, colourLabel: COLOUR_LABEL[col.colour], colourAuto: col.auto, colourWhy: col.why,
    overridden: !!c.colourOverride, createdAt: c.createdAt,
  };
}

export const customers = new Hono<AppEnv>();
customers.use("*", requireAuth, requireRole("admin", "user"));

const idOf = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HTTPException(400, { message: "invalid_input" });
  return n;
};
const dupe = (c: Context<AppEnv>, field: "mobile" | "id", other: Row) =>
  c.json({ error: field === "mobile" ? "duplicate_mobile" : "duplicate_id", existing: { id: other.id, name: other.name, colour: colourOf(other).colour, colourLabel: COLOUR_LABEL[colourOf(other).colour] } }, 409);

customers.get("/", async (c) => {
  const a = c.get("auth");
  const page = await customerData(getDb(c.env.DB), a.shopId!).list({
    q: c.req.query("q"),
    offset: Math.max(0, Number(c.req.query("offset")) || 0),
  });
  const stats = await customerStats(a.shopId!, page.customers.map((x) => x.id));
  return c.json({
    customers: page.customers.map((x) => {
      const col = colourOf(x, stats.get(x.id));
      return {
        id: x.id, name: x.name, mobile: x.mobile, idType: x.idType, idMasked: maskId(x.idType, x.idNumber),
        hasFront: !!x.frontKey, hasBack: !!x.backKey,
        colour: col.colour, colourLabel: COLOUR_LABEL[col.colour], colourWhy: col.why,
      };
    }),
    more: page.more,
  });
});

customers.get("/:id", async (c) => {
  const a = c.get("auth");
  const row = await customerData(getDb(c.env.DB), a.shopId!).get(idOf(c.req.param("id")));
  if (!row) throw new HTTPException(404, { message: "not_found" });
  return c.json({ customer: await view(row, a.shopId!) });
});

customers.post("/", async (c) => {
  const a = c.get("auth");
  const p = customerSchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success || p.data.idNumber === undefined) {
    return c.json({ error: "invalid_input", field: p.success ? "idNumber" : String(p.error.issues[0]?.path[0] ?? "") }, 400);
  }
  const v = p.data;
  const idNumber = normalizeId(v.idType, v.idNumber!);
  const db = getDb(c.env.DB);
  const data = customerData(db, a.shopId!);
  const other = await data.findDuplicate({ mobile: v.mobile, idNumber });
  if (other) return dupe(c, other.mobile === v.mobile ? "mobile" : "id", other);
  let row: Row;
  try {
    row = await data.create({ ...v, idNumber, createdBy: a.userId });
  } catch {
    throw new HTTPException(409, { message: "duplicate_customer" }); // two staff saving the same person at once
  }
  await shopData(db, a.shopId!).log(a.userId, "customer_added", String(row.id));
  return c.json({ customer: await view(row, a.shopId!) }, 201);
});

customers.put("/:id", async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const p = customerSchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_input", field: String(p.error.issues[0]?.path[0] ?? "") }, 400);
  const v = p.data;
  const db = getDb(c.env.DB);
  const data = customerData(db, a.shopId!);
  const cur = await data.get(id);
  if (!cur) throw new HTTPException(404, { message: "not_found" });
  if (v.idNumber === undefined && v.idType !== cur.idType) throw new HTTPException(400, { message: "invalid_input" });
  const idNumber = v.idNumber === undefined ? cur.idNumber : normalizeId(v.idType, v.idNumber);
  const other = await data.findDuplicate({ mobile: v.mobile, idNumber, excludeId: id });
  if (other) return dupe(c, other.mobile === v.mobile ? "mobile" : "id", other);
  try {
    await data.update(id, {
      name: v.name, nameLower: v.name.toLowerCase(), mobile: v.mobile, altMobile: v.altMobile ?? null, idType: v.idType, idNumber,
      address: v.address, workSite: v.workSite ?? null, referencePerson: v.referencePerson ?? null, note: v.note ?? null,
    });
  } catch {
    throw new HTTPException(409, { message: "duplicate_customer" });
  }
  await shopData(db, a.shopId!).log(a.userId, "customer_edited", String(id));
  return c.json({ customer: await view((await data.get(id))!, a.shopId!) });
});

customers.delete("/:id", requireRole("admin"), async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const db = getDb(c.env.DB);
  const data = customerData(db, a.shopId!);
  const cur = await data.get(id);
  if (!cur) throw new HTTPException(404, { message: "not_found" });
  // Phase 4 adds: refuse while the customer has a tool out or money due.
  if (!(await data.remove(id))) throw new HTTPException(404, { message: "not_found" });
  for (const k of [cur.frontKey, cur.backKey]) if (k) await c.env.PHOTOS.delete(k);
  await shopData(db, a.shopId!).log(a.userId, "customer_deleted", String(id));
  return c.json({ ok: true });
});

customers.post("/:id/colour", requireRole("admin"), async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const p = colourOverrideSchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) throw new HTTPException(400, { message: "invalid_input" });
  const db = getDb(c.env.DB);
  const ok = await customerData(db, a.shopId!).update(id, { colourOverride: p.data.colour, overrideReason: p.data.colour ? (p.data.reason ?? null) : null });
  if (!ok) throw new HTTPException(404, { message: "not_found" });
  await shopData(db, a.shopId!).log(a.userId, "customer_colour_set", `${id}:${p.data.colour ?? "auto"}`);
  return c.json({ ok: true });
});

// ---- ID photos: private. Role and shop are checked, and every view is recorded. ----
const sideOf = (v: string) => {
  if (v !== "front" && v !== "back") throw new HTTPException(400, { message: "invalid_input" });
  return v;
};

customers.put("/:id/photos/:side", async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const side = sideOf(c.req.param("side"));
  const db = getDb(c.env.DB);
  const data = customerData(db, a.shopId!);
  const cur = await data.get(id);
  if (!cur) throw new HTTPException(404, { message: "not_found" });
  const body = await readJpeg(c);
  const key = `shops/${a.shopId}/ids/${id}-${side}-${crypto.randomUUID()}.jpg`;
  await c.env.PHOTOS.put(key, body, { httpMetadata: { contentType: "image/jpeg" } });
  await data.setPhotoKey(id, side, key);
  const old = side === "front" ? cur.frontKey : cur.backKey;
  if (old) await c.env.PHOTOS.delete(old);
  await shopData(db, a.shopId!).log(a.userId, "id_photo_saved", `${id}:${side}`);
  return c.json({ ok: true });
});

customers.get("/:id/photos/:side", async (c) => {
  const a = c.get("auth");
  const id = idOf(c.req.param("id"));
  const side = sideOf(c.req.param("side"));
  const db = getDb(c.env.DB);
  const cur = await customerData(db, a.shopId!).get(id);
  const key = side === "front" ? cur?.frontKey : cur?.backKey;
  const obj = key ? await c.env.PHOTOS.get(key) : null;
  if (!obj) throw new HTTPException(404, { message: "not_found" });
  await shopData(db, a.shopId!).log(a.userId, "id_photo_viewed", `${id}:${side}`);
  return photoResponse(obj);
});
