import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { loginSchema, setupSchema } from "@tr/shared";
import { getDb, schema, type Db } from "../db";
import { decryptText, hashPassword, randomToken, sha256, verifyPassword } from "../lib/crypto";
import { clearFails, hit, lockedUntil, recordFail } from "../lib/ratelimit";
import {
  activeDeviceCount,
  createSession,
  deviceLimitFor,
  refreshSession,
  revokeAllForUser,
  revokeSession,
  type Tokens,
} from "../lib/session";
import { verifyTotp } from "../lib/totp";
import { COOKIE_ACCESS, COOKIE_CSRF, COOKIE_REFRESH, requireAuth } from "../middleware";
import type { AppEnv } from "../types";

const { users, shops, setupLinks } = schema;
export const auth = new Hono<AppEnv>();

const isApp = (c: { req: { header: (n: string) => string | undefined } }) => c.req.header("x-client") === "app";

function deliver(c: any, t: Tokens) {
  if (isApp(c)) {
    return { accessToken: t.access, refreshToken: t.refresh, accessExpiresAt: t.accessExpiresAt };
  }
  const base = { secure: true, sameSite: "Strict" as const };
  setCookie(c, COOKIE_ACCESS, t.access, { ...base, httpOnly: true, path: "/", maxAge: 15 * 60 });
  setCookie(c, COOKIE_REFRESH, t.refresh, { ...base, httpOnly: true, path: "/auth", maxAge: 30 * 86400 });
  setCookie(c, COOKIE_CSRF, randomToken(16), { ...base, httpOnly: false, path: "/", maxAge: 30 * 86400 });
  return { accessExpiresAt: t.accessExpiresAt };
}

// A fixed hash so unknown users cost the same time as known ones.
const DUMMY_HASH = "pbkdf2$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000";

auth.post("/login", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if ((await hit(c.env.DB, `ip:${ip}`, 60_000)) > 20) {
    throw new HTTPException(429, { message: "too_many_requests" });
  }
  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "invalid_input" });
  const { mobile, password, totp, device } = parsed.data;

  if (await lockedUntil(c.env.DB, mobile)) throw new HTTPException(429, { message: "locked" });

  const db = getDb(c.env.DB);
  const [row] = await db
    .select({ user: users, shop: shops })
    .from(users)
    .leftJoin(shops, eq(shops.id, users.shopId))
    .where(eq(users.mobile, mobile));

  const ok = await verifyPassword(password, row?.user.passwordHash ?? DUMMY_HASH);
  const u = row?.user;
  if (!ok || !u || u.status === "pending") {
    await recordFail(c.env.DB, mobile);
    throw new HTTPException(401, { message: "invalid_login" });
  }

  if (u.role === "owner") {
    if (!totp) throw new HTTPException(401, { message: "totp_required" });
    const secret = u.totpSecretEnc ? await decryptText(u.totpSecretEnc, c.env.TOTP_ENC_KEY) : null;
    if (!secret || !verifyTotp(secret, totp)) {
      await recordFail(c.env.DB, mobile);
      throw new HTTPException(401, { message: "invalid_login" });
    }
  }
  if (u.status === "disabled") throw new HTTPException(403, { message: "account_disabled" });
  if (row.shop?.blockedAt) throw new HTTPException(403, { message: "shop_blocked" });

  if ((await activeDeviceCount(db, u.id)) >= (await deviceLimitFor(db, u.shopId))) {
    throw new HTTPException(409, { message: "device_limit" });
  }
  await clearFails(c.env.DB, mobile);
  const tokens = await createSession(db, u.id, device);
  return c.json({ ...deliver(c, tokens), role: u.role, name: u.name });
});

auth.post("/refresh", async (c) => {
  const body = isApp(c) ? await c.req.json().catch(() => ({})) : {};
  const token = isApp(c) ? (body as any).refreshToken : getCookie(c, COOKIE_REFRESH);
  if (typeof token !== "string") throw new HTTPException(401, { message: "not_logged_in" });
  const r = await refreshSession(getDb(c.env.DB), token);
  if (!r) throw new HTTPException(401, { message: "not_logged_in" });
  return c.json(deliver(c, r.tokens));
});

auth.post("/logout", requireAuth, async (c) => {
  await revokeSession(getDb(c.env.DB), c.get("auth").sessionId);
  for (const n of [COOKIE_ACCESS, COOKIE_CSRF]) deleteCookie(c, n, { path: "/" });
  deleteCookie(c, COOKIE_REFRESH, { path: "/auth" });
  return c.json({ ok: true });
});

auth.post("/logout-all", requireAuth, async (c) => {
  await revokeAllForUser(getDb(c.env.DB), c.get("auth").userId);
  return c.json({ ok: true });
});

/** Completes a setup link: the user chooses their own password. A link works once. */
auth.post("/setup", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if ((await hit(c.env.DB, `ip:${ip}`, 60_000)) > 20) {
    throw new HTTPException(429, { message: "too_many_requests" });
  }
  const parsed = setupSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "invalid_input" });
  const db = getDb(c.env.DB);
  const [link] = await db
    .select()
    .from(setupLinks)
    .where(eq(setupLinks.tokenHash, await sha256(parsed.data.token)));
  if (!link || link.usedAt || link.expiresAt < Date.now()) {
    throw new HTTPException(400, { message: "link_invalid" });
  }
  const [user] = await db.select().from(users).where(eq(users.id, link.userId));
  if (!user || user.role === "owner") throw new HTTPException(400, { message: "link_invalid" });

  // Claim the link first; only one request can win.
  const claimed = await db
    .update(setupLinks)
    .set({ usedAt: new Date().toISOString() })
    .where(and(eq(setupLinks.id, link.id), isNull(setupLinks.usedAt)))
    .returning({ id: setupLinks.id });
  if (claimed.length !== 1) throw new HTTPException(400, { message: "link_invalid" });

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(parsed.data.password), status: user.status === "disabled" ? "disabled" : "active" })
    .where(eq(users.id, user.id));
  await revokeAllForUser(db, user.id);
  return c.json({ ok: true });
});

auth.get("/me", requireAuth, async (c) => {
  const a = c.get("auth");
  return c.json({ userId: a.userId, role: a.role, name: a.name, shopId: a.shopId });
});
export type { Db };
