import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { newStaffSchema } from "@tr/shared";
import { getDb } from "../db";
import { shopData } from "../db/scoped";
import { createSetupLink } from "../lib/links";
import { revokeAllForUser } from "../lib/session";
import { requireAuth, requireRole } from "../middleware";
import type { AppEnv } from "../types";

/** Shop admin: manage staff. Every query is scoped to the session's shop. */
export const staff = new Hono<AppEnv>();
staff.use("*", requireAuth, requireRole("admin"));

const idParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HTTPException(400, { message: "invalid_input" });
  return n;
};

staff.get("/", async (c) => {
  const a = c.get("auth");
  return c.json({ staff: await shopData(getDb(c.env.DB), a.shopId!).listStaff() });
});

staff.post("/", async (c) => {
  const a = c.get("auth");
  const parsed = newStaffSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "invalid_input" });
  const db = getDb(c.env.DB);
  const data = shopData(db, a.shopId!);
  let id: number | null;
  try {
    id = await data.addStaff(parsed.data.name, parsed.data.mobile);
  } catch {
    throw new HTTPException(409, { message: "mobile_in_use" });
  }
  if (id == null) throw new HTTPException(409, { message: "user_limit_reached" });
  const token = await createSetupLink(db, id);
  await data.log(a.userId, "staff_added", String(id));
  return c.json({ id, setupToken: token }, 201);
});

staff.post("/:id/disable", async (c) => {
  const a = c.get("auth");
  const id = idParam(c.req.param("id"));
  const db = getDb(c.env.DB);
  const data = shopData(db, a.shopId!);
  if (!(await data.disableStaff(id))) throw new HTTPException(404, { message: "not_found" });
  await revokeAllForUser(db, id); // takes effect at once
  await data.log(a.userId, "staff_disabled", String(id));
  return c.json({ ok: true });
});

staff.post("/:id/enable", async (c) => {
  const a = c.get("auth");
  const id = idParam(c.req.param("id"));
  const data = shopData(getDb(c.env.DB), a.shopId!);
  if (!(await data.getStaff(id))) throw new HTTPException(404, { message: "not_found" });
  if (!(await data.enableStaff(id))) throw new HTTPException(409, { message: "user_limit_reached" });
  await data.log(a.userId, "staff_enabled", String(id));
  return c.json({ ok: true });
});

staff.post("/:id/logout-devices", async (c) => {
  const a = c.get("auth");
  const id = idParam(c.req.param("id"));
  const db = getDb(c.env.DB);
  if (!(await shopData(db, a.shopId!).getStaff(id))) throw new HTTPException(404, { message: "not_found" });
  await revokeAllForUser(db, id);
  return c.json({ ok: true });
});

/** Reset password: issues a new one-time link. The admin never sees the password. */
staff.post("/:id/setup-link", async (c) => {
  const a = c.get("auth");
  const id = idParam(c.req.param("id"));
  const db = getDb(c.env.DB);
  const data = shopData(db, a.shopId!);
  const u = await data.getStaff(id);
  if (!u || u.role !== "user") throw new HTTPException(404, { message: "not_found" });
  const token = await createSetupLink(db, id);
  await data.log(a.userId, "staff_reset_link", String(id));
  return c.json({ setupToken: token });
});
