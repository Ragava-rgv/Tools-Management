import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { DEFAULT_DEVICE_LIMIT } from "@tr/shared";
import { type Db, schema } from "../db";
import { randomToken, sha256 } from "./crypto";

const { sessions, users, shops, plans } = schema;

export const ACCESS_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;

export type Tokens = { access: string; refresh: string; accessExpiresAt: number };

export async function activeDeviceCount(db: Db, userId: number): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, Date.now())));
  return r?.n ?? 0;
}

export async function deviceLimitFor(db: Db, shopId: number | null): Promise<number> {
  if (shopId == null) return Number.MAX_SAFE_INTEGER; // owner
  const [r] = await db
    .select({ d: plans.deviceLimit })
    .from(shops)
    .leftJoin(plans, eq(plans.id, shops.planId))
    .where(eq(shops.id, shopId));
  return r?.d ?? DEFAULT_DEVICE_LIMIT;
}

export async function createSession(db: Db, userId: number, device: string): Promise<Tokens> {
  const access = randomToken();
  const refresh = randomToken();
  const now = Date.now();
  await db.insert(sessions).values({
    userId,
    device,
    accessHash: await sha256(access),
    accessExpiresAt: now + ACCESS_TTL_MS,
    refreshHash: await sha256(refresh),
    expiresAt: now + REFRESH_TTL_MS,
  });
  return { access, refresh, accessExpiresAt: now + ACCESS_TTL_MS };
}

/** Looks up a live session. Checks session, user and shop block on every call, so blocking is immediate. */
export async function authenticate(db: Db, accessToken: string) {
  const [r] = await db
    .select({ session: sessions, user: users, shop: shops })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(shops, eq(shops.id, users.shopId))
    .where(
      and(
        eq(sessions.accessHash, await sha256(accessToken)),
        isNull(sessions.revokedAt),
        gt(sessions.accessExpiresAt, Date.now()),
      ),
    )
    .limit(1);
  if (!r || r.user.status !== "active") return null;
  if (r.shop?.blockedAt) return null;
  return r;
}

export type RefreshResult = { tokens: Tokens; userId: number } | null;

/** Rotates the refresh token. Reusing an old refresh token revokes the session. */
export async function refreshSession(db: Db, refreshToken: string): Promise<RefreshResult> {
  const h = await sha256(refreshToken);
  const now = Date.now();
  const [r] = await db
    .select({ session: sessions, user: users, shop: shops })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(shops, eq(shops.id, users.shopId))
    .where(and(eq(sessions.refreshHash, h), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!r) {
    // Reuse of an already-rotated token means it may be stolen: end that session.
    await db
      .update(sessions)
      .set({ revokedAt: new Date().toISOString() })
      .where(and(eq(sessions.prevRefreshHash, h), isNull(sessions.revokedAt)));
    return null;
  }
  if (r.user.status !== "active" || r.shop?.blockedAt) return null;

  const access = randomToken();
  const refresh = randomToken();
  const moved = await db
    .update(sessions)
    .set({
      accessHash: await sha256(access),
      accessExpiresAt: now + ACCESS_TTL_MS,
      refreshHash: await sha256(refresh),
      prevRefreshHash: h,
    })
    .where(and(eq(sessions.id, r.session.id), eq(sessions.refreshHash, h), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  if (moved.length !== 1) return null;
  return { userId: r.user.id, tokens: { access, refresh, accessExpiresAt: now + ACCESS_TTL_MS } };
}

export async function revokeSession(db: Db, sessionId: number) {
  await db.update(sessions).set({ revokedAt: new Date().toISOString() }).where(eq(sessions.id, sessionId));
}

export async function revokeAllForUser(db: Db, userId: number, exceptSessionId?: number) {
  await db
    .update(sessions)
    .set({ revokedAt: new Date().toISOString() })
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        exceptSessionId ? ne(sessions.id, exceptSessionId) : undefined,
      ),
    );
}
