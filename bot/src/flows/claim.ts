import * as copy from "../copy";
import { intVar, type Env } from "../env";
import { allow } from "../db/ratelimit";
import { claimVoucher, deviceRvmIdHex } from "../db/vouchers";
import { creditPending, ensureRecycler, totalBalance } from "../db/recyclers";
import { enqueue } from "../db/outbox";
import { verifyVoucher, hexToBytes, type VoucherClaim } from "../voucher";

/**
 * Redeem an offline code.
 *
 * Order matters and is not negotiable:
 *   rate limit -> signature -> single-use claim -> credit -> queue chain work
 *
 * The signature check comes before any database write so forged codes cost us
 * nothing, and the single-use insert comes before the credit so a duplicate can
 * never reach the balance. Chain settlement is queued last because it is the
 * only step allowed to be slow or to fail.
 */
export async function handleClaim(env: Env, waId: string, text: string): Promise<string> {
  // ~1e9 guesses to forge a tag; this is what keeps that out of reach.
  if (!(await allow(env.DB, `claim:${waId}`, 10, 3600))) {
    return copy.tooManyAttempts();
  }

  const maxAgeDays = intVar(env.VOUCHER_MAX_AGE_DAYS, 30);
  let rootSecret: Uint8Array;
  try {
    rootSecret = hexToBytes(env.RVM_ROOT_SECRET);
  } catch {
    throw new Error("RVM_ROOT_SECRET is not valid hex");
  }

  const result = await verifyVoucher(text, rootSecret, maxAgeDays);
  if (!result.ok) {
    return result.error === "expired" ? copy.expiredCode(maxAgeDays) : copy.badCode();
  }

  const claim = result.claim;
  const { recycler } = await ensureRecycler(env.DB, waId);

  const outcome = await claimVoucher(env.DB, claim, waId);
  if (outcome.status === "device_inactive") return copy.deviceInactive();
  if (outcome.status === "already_claimed") {
    return outcome.by === waId ? copy.alreadyClaimed() : copy.claimedBySomeoneElse();
  }

  const points = claim.points * intVar(env.POINTS_PER_BOTTLE, 1);
  await creditPending(env.DB, waId, points, claim.points);

  await enqueue(env.DB, "mint_points", waId, {
    points,
    petCount: claim.points,
    greenId: recycler.green_id,
    deviceId: claim.deviceId,
    // Deterministic, so a replayed job cannot look like a second session.
    sessionId: `${claim.deviceId}-${claim.counter}`,
    rvmIdHex: await deviceRvmIdHex(env.DB, claim.deviceId),
    done: [] as string[],
  } satisfies SettlementPayload);

  // Read back so the number quoted is the number stored, not one computed here.
  const updated = await ensureRecycler(env.DB, waId);
  return copy.claimed(points, totalBalance(updated.recycler), updated.recycler.pending_points);
}

export interface SettlementPayload {
  points: number;
  petCount: number;
  greenId: string;
  deviceId: number;
  sessionId: string;
  rvmIdHex: string | null;
  done: string[];
}

export type { VoucherClaim };
