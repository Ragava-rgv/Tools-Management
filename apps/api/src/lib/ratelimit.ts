/** Fixed-window counter in D1. Returns the new count for the key. */
export async function hit(d1: D1Database, key: string, windowMs: number): Promise<number> {
  const now = Date.now();
  const row = await d1
    .prepare(
      `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
       RETURNING count`,
    )
    .bind(key, now, now - windowMs)
    .first<{ count: number }>();
  return row?.count ?? 1;
}

export const MAX_FAILS = 5;
export const LOCK_MS = 15 * 60 * 1000;

export async function lockedUntil(d1: D1Database, mobile: string): Promise<number | null> {
  const r = await d1
    .prepare("SELECT locked_until FROM rate_limits WHERE key = ?")
    .bind(`login:${mobile}`)
    .first<{ locked_until: number | null }>();
  return r?.locked_until && r.locked_until > Date.now() ? r.locked_until : null;
}

export async function recordFail(d1: D1Database, mobile: string) {
  const n = await hit(d1, `login:${mobile}`, LOCK_MS);
  if (n >= MAX_FAILS) {
    await d1
      .prepare("UPDATE rate_limits SET locked_until = ?, count = 0 WHERE key = ?")
      .bind(Date.now() + LOCK_MS, `login:${mobile}`)
      .run();
  }
}

export async function clearFails(d1: D1Database, mobile: string) {
  await d1.prepare("DELETE FROM rate_limits WHERE key = ?").bind(`login:${mobile}`).run();
}
