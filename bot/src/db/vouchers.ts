import { now } from "../env";
import type { VoucherClaim } from "../voucher";

export type ClaimOutcome =
  | { status: "claimed" }
  | { status: "already_claimed"; by: string; at: number }
  | { status: "device_inactive" };

/**
 * Single-use enforcement for offline codes.
 *
 * The insert IS the claim: (device_id, counter) is the primary key, so two
 * concurrent webhooks carrying the same code cannot both succeed no matter how
 * they interleave. Checking first and inserting after would leave exactly that
 * race open, and the race is worth real money.
 */
export async function claimVoucher(
  db: D1Database,
  claim: VoucherClaim,
  waId: string,
): Promise<ClaimOutcome> {
  const device = await db
    .prepare("SELECT active FROM devices WHERE device_id = ?")
    .bind(claim.deviceId)
    .first<{ active: number }>();
  // An unregistered device is allowed through: the signature already proves the
  // machine holds the fleet secret, and blocking on registration would strand
  // vouchers from a machine someone forgot to add. Explicit deactivation is
  // what we honour, because that is the revocation path.
  if (device && device.active === 0) return { status: "device_inactive" };

  try {
    await db
      .prepare(
        `INSERT INTO vouchers (device_id, counter, code, points, issued_day, redeemed_by, redeemed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(claim.deviceId, claim.counter, claim.code, claim.points, claim.day, waId, now())
      .run();
    return { status: "claimed" };
  } catch {
    const existing = await db
      .prepare("SELECT redeemed_by, redeemed_at FROM vouchers WHERE device_id = ? AND counter = ?")
      .bind(claim.deviceId, claim.counter)
      .first<{ redeemed_by: string; redeemed_at: number }>();
    if (existing) return { status: "already_claimed", by: existing.redeemed_by, at: existing.redeemed_at };
    throw new Error(`voucher insert failed for device ${claim.deviceId}/${claim.counter}`);
  }
}

export async function recentClaims(db: D1Database, waId: string, limit = 5) {
  const res = await db
    .prepare(
      `SELECT code, points, redeemed_at, device_id
         FROM vouchers WHERE redeemed_by = ? ORDER BY redeemed_at DESC LIMIT ?`,
    )
    .bind(waId, limit)
    .all<{ code: string; points: number; redeemed_at: number; device_id: number }>();
  return res.results ?? [];
}

export async function deviceRvmIdHex(db: D1Database, deviceId: number): Promise<string | null> {
  const row = await db
    .prepare("SELECT rvm_id_hex FROM devices WHERE device_id = ?")
    .bind(deviceId)
    .first<{ rvm_id_hex: string | null }>();
  return row?.rvm_id_hex ?? null;
}
