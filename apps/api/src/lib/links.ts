import { eq } from "drizzle-orm";
import { type Db, schema } from "../db";
import { randomToken, sha256 } from "./crypto";

export const SETUP_LINK_TTL_MS = 48 * 3600 * 1000;

/** Creates a one-time setup link token. Only its hash is stored. */
export async function createSetupLink(db: Db, userId: number): Promise<string> {
  const token = randomToken(32);
  // Older unused links stop working when a new one is issued.
  await db
    .update(schema.setupLinks)
    .set({ usedAt: new Date().toISOString() })
    .where(eq(schema.setupLinks.userId, userId));
  await db.insert(schema.setupLinks).values({
    userId,
    tokenHash: await sha256(token),
    expiresAt: Date.now() + SETUP_LINK_TTL_MS,
  });
  return token;
}
