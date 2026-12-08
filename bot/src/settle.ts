import type { Env } from "./env";
import { claimDue, markDone, markRetry, saveProgress, type OutboxJob } from "./db/outbox";
import { getRecycler, setHederaAccount, settlePending } from "./db/recyclers";
import { sweep } from "./db/ratelimit";
import { createRecyclerAccount } from "./hedera/account";
import { mintPoints, publishReceipt, recordDeposit } from "./hedera/points";
import type { SettlementPayload } from "./flows/claim";

/**
 * Drains the chain outbox.
 *
 * Called two ways: inline via `waitUntil` right after a claim, so the common
 * case settles in seconds, and from cron every minute, which is what actually
 * makes it durable when the inline attempt dies with the isolate.
 */
export async function drainOutbox(env: Env, limit = 5): Promise<{ done: number; failed: number }> {
  const jobs = await claimDue(env.DB, limit);
  let done = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      const txId = await runJob(env, job);
      await markDone(env.DB, job.id, txId);
      done++;
    } catch (err) {
      await markRetry(env.DB, job, err instanceof Error ? err.message : String(err));
      failed++;
    }
  }
  return { done, failed };
}

async function runJob(env: Env, job: OutboxJob): Promise<string | null> {
  switch (job.kind) {
    case "mint_points":
      return settleDeposit(env, job);
    default:
      throw new Error(`unknown outbox kind: ${job.kind}`);
  }
}

/**
 * The deposit saga.
 *
 * Steps are recorded in the payload as they succeed, because they are not
 * equally safe to repeat: creating an account twice strands HBAR, minting twice
 * issues real tokens that were never earned. A retry resumes rather than
 * restarts, and the *only* thing a crash can cost is a delay.
 */
async function settleDeposit(env: Env, job: OutboxJob): Promise<string | null> {
  const payload = JSON.parse(job.payload) as SettlementPayload;
  const done = new Set(payload.done ?? []);
  let lastTx: string | null = null;

  const complete = async (step: string) => {
    done.add(step);
    payload.done = [...done];
    await saveProgress(env.DB, job.id, payload);
  };

  const recycler = await getRecycler(env.DB, job.wa_id);
  if (!recycler) throw new Error(`recycler ${job.wa_id} vanished`);

  // 1. Custodial account. Lazy rather than at signup: most numbers that message
  //    us never claim anything, and an account costs real HBAR.
  let accountId = recycler.hedera_account_id;
  if (!accountId) {
    const created = await createRecyclerAccount(env);
    await setHederaAccount(env.DB, job.wa_id, created.accountId, created.evmAddress, created.encryptedPrivateKey);
    accountId = created.accountId;
    lastTx = created.transactionId;
    await complete("account");
  }

  // 2. Mint. The one genuinely unrepeatable step.
  if (!done.has("mint")) {
    const res = await mintPoints(env, accountId, payload.points);
    lastTx = res.transactionId;
    await complete("mint");
    // Only now is the balance real, so only now does it move out of pending.
    await settlePending(env.DB, job.wa_id, payload.points);
    await complete("settled");
  }

  // 3. Anchor the deposit for analytics and ESG reporting. Best-effort: the
  //    recycler already has their points, and an unregistered machine is an
  //    ops gap, not a reason to keep retrying their reward forever.
  if (!done.has("deposit") && payload.rvmIdHex) {
    try {
      const res = await recordDeposit(env, {
        greenId: payload.greenId,
        rvmIdHex: payload.rvmIdHex,
        petCount: payload.petCount,
        pointsAwarded: payload.points,
        mediaUri: "",
        sessionId: payload.sessionId,
      });
      lastTx = res.transactionId;
    } catch (err) {
      console.warn("recordDeposit failed, points already credited", {
        job: job.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    await complete("deposit");
  }

  if (!done.has("receipt")) {
    try {
      await publishReceipt(env, {
        greenId: payload.greenId,
        device: payload.deviceId,
        session: payload.sessionId,
        pet: payload.petCount,
        points: payload.points,
      });
    } catch (err) {
      console.warn("HCS receipt failed", { job: job.id, error: String(err) });
    }
    await complete("receipt");
  }

  return lastTx;
}

/** Housekeeping the cron does alongside draining. */
export async function nightlySweep(env: Env): Promise<void> {
  await sweep(env.DB);
  await env.DB.prepare("DELETE FROM processed_events WHERE created_at < ?")
    .bind(Math.floor(Date.now() / 1000) - 7 * 86400)
    .run();
}
