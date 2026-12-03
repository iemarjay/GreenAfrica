import { now } from "../env";

/**
 * Fixed-window counters.
 *
 * The voucher tag is 30 bits, so blind forgery costs ~1e9 attempts. That is
 * only out of reach if guessing is throttled - this is the half of that
 * argument that lives in the Worker.
 */
export async function allow(
  db: D1Database,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const ts = now();
  const windowStart = ts - (ts % windowSeconds);
  const key = `${bucket}:${windowStart}`;

  await db
    .prepare(
      `INSERT INTO rate_limits (bucket, hits, window_start) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1`,
    )
    .bind(key, windowStart)
    .run();

  const row = await db
    .prepare("SELECT hits FROM rate_limits WHERE bucket = ?")
    .bind(key)
    .first<{ hits: number }>();
  return (row?.hits ?? 0) <= limit;
}

/** Drop windows nothing will read again. Called from cron. */
export async function sweep(db: D1Database, olderThanSeconds = 86400): Promise<void> {
  await db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(now() - olderThanSeconds).run();
}
