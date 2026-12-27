import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { accessState, istDate, type Role } from "@tr/shared";
import { getDb } from "./db";
import { timingSafeEqual } from "./lib/crypto";
import { authenticate } from "./lib/session";
import { getSettings } from "./lib/settings";
import type { AppEnv } from "./types";

export const COOKIE_ACCESS = "tr_at";
export const COOKIE_REFRESH = "tr_rt";
export const COOKIE_CSRF = "tr_csrf";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Double-submit CSRF check, for requests that rely on cookies (not Bearer tokens). */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  const usesCookie =
    !c.req.header("authorization") && (getCookie(c, COOKIE_ACCESS) || getCookie(c, COOKIE_REFRESH));
  if (!SAFE.has(c.req.method) && usesCookie) {
    const cookie = getCookie(c, COOKIE_CSRF) ?? "";
    const header = c.req.header("x-csrf-token") ?? "";
    if (!cookie || !timingSafeEqual(cookie, header)) {
      throw new HTTPException(403, { message: "csrf_failed" });
    }
  }
  await next();
};

export function bearerOrCookie(c: Context<AppEnv>): { token: string; viaCookie: boolean } | null {
  const h = c.req.header("authorization");
  if (h?.startsWith("Bearer ")) return { token: h.slice(7), viaCookie: false };
  const ck = getCookie(c, COOKIE_ACCESS);
  return ck ? { token: ck, viaCookie: true } : null;
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const found = bearerOrCookie(c);
  if (!found) throw new HTTPException(401, { message: "not_logged_in" });
  const db = getDb(c.env.DB);
  const r = await authenticate(db, found.token);
  if (!r) throw new HTTPException(401, { message: "not_logged_in" });

  if (r.shop) {
    const state = accessState(
      { accessUntil: r.shop.accessUntil, blockedAt: r.shop.blockedAt },
      istDate(),
      (await getSettings(db)).graceDays,
    );
    // View only: the shop can read and download, but not change anything.
    if (state === "view_only" && !SAFE.has(c.req.method) && c.req.path !== "/auth/logout") {
      throw new HTTPException(403, { message: "view_only" });
    }
  }
  c.set("auth", {
    userId: r.user.id,
    role: r.user.role,
    shopId: r.user.shopId,
    name: r.user.name,
    sessionId: r.session.id,
    viaCookie: found.viaCookie,
  });
  await next();
};

export const requireRole = (...roles: Role[]): MiddlewareHandler<AppEnv> => async (c, next) => {
  if (!roles.includes(c.get("auth").role)) throw new HTTPException(403, { message: "forbidden" });
  await next();
};
