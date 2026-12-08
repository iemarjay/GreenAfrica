import { now } from "../env";

/**
 * Durable queue for on-chain work.
 *
 * The bot answers on WhatsApp in a few hundred milliseconds; Hedera settles in
 * ~5 seconds and its RPC can be down entirely. Coupling the two would make a
 * testnet hiccup look to the recycler like a lost reward. So the reply is
 * driven by D1 and the chain catches up: an inline attempt via waitUntil, and
 * a cron sweep that retries whatever that missed.
 */

export type OutboxKind = "create_account" | "mint_points" | "record_deposit" | "hcs_receipt" | "burn_points";

export interface OutboxJob {
  id: number;
  kind: OutboxKind;
  wa_id: string;
  payload: string;
  attempts: number;
}

const MAX_ATTEMPTS = 8;

export async function enqueue(
  db: D1Database,
  kind: OutboxKind,
  waId: string,
  payload: unknown,
): Promise<number> {
  const ts = now();
  const res = await db
    .prepare(
      `INSERT INTO outbox (kind, wa_id, payload, run_after, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(kind, waId, JSON.stringify(payload), ts, ts, ts)
    .run();
  return Number(res.meta.last_row_id ?? 0);
}

/**
 * Take up to `limit` due jobs.
 *
 * Pushing run_after forward as part of the claim is what stops the cron sweep
 * and an inline waitUntil from working the same job at once - a double mint is
 * not recoverable by an apology.
 */
export async function claimDue(db: D1Database, limit = 10, leaseSeconds = 90): Promise<OutboxJob[]> {
  const ts = now();
  const due = await db
    .prepare(
      `SELECT id, kind, wa_id, payload, attempts FROM outbox
        WHERE status = 'pending' AND run_after <= ?
        ORDER BY run_after ASC LIMIT ?`,
    )
    .bind(ts, limit)
    .all<OutboxJob>();

  const jobs: OutboxJob[] = [];
  for (const job of due.results ?? []) {
    const claimed = await db
      .prepare(
        `UPDATE outbox SET run_after = ?, attempts = attempts + 1, updated_at = ?
          WHERE id = ? AND status = 'pending' AND run_after <= ?`,
      )
      .bind(ts + leaseSeconds, ts, job.id, ts)
      .run();
    if ((claimed.meta.changes ?? 0) > 0) jobs.push(job);
  }
  return jobs;
}

export async function markDone(db: D1Database, id: number, txId: string | null): Promise<void> {
  await db
    .prepare("UPDATE outbox SET status = 'done', tx_id = ?, last_error = NULL, updated_at = ? WHERE id = ?")
    .bind(txId, now(), id)
    .run();
}

/** Back off exponentially, then give up and leave the row for a human. */
export async function markRetry(db: D1Database, job: OutboxJob, error: string): Promise<void> {
  const attempts = job.attempts + 1;
  const ts = now();
  if (attempts >= MAX_ATTEMPTS) {
    await db
      .prepare("UPDATE outbox SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?")
      .bind(error.slice(0, 500), ts, job.id)
      .run();
    return;
  }
  const backoff = Math.min(2 ** attempts * 15, 900);
  await db
    .prepare("UPDATE outbox SET run_after = ?, last_error = ?, updated_at = ? WHERE id = ?")
    .bind(ts + backoff, error.slice(0, 500), ts, job.id)
    .run();
}

/**
 * Record progress inside a multi-step job.
 *
 * Settlement is a small saga - create account, register, mint, record deposit -
 * and only some steps are safe to repeat. Minting is not: a retry after a
 * partial failure would issue tokens twice. So each completed step is written
 * back into the payload and skipped on the next attempt.
 */
export async function saveProgress(db: D1Database, id: number, payload: unknown): Promise<void> {
  await db
    .prepare("UPDATE outbox SET payload = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(payload), now(), id)
    .run();
}
