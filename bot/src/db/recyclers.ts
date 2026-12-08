import { now } from "../env";

export interface Recycler {
  wa_id: string;
  green_id: string;
  display_name: string | null;
  referral_code: string;
  referred_by: string | null;
  hedera_account_id: string | null;
  evm_address: string | null;
  encrypted_private_key: string | null;
  /** Settled on-chain. */
  points: number;
  /** Credited locally, still in the outbox. Shown so a reply is never a lie. */
  pending_points: number;
  lifetime_pet: number;
  onboarded_at: number | null;
  created_at: number;
  updated_at: number;
}

const randomDigits = (n: number): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => String(b % 10)).join("");
};

const randomAlnum = (n: number): string => {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
};

/** Matches the webapp's GRN-YYYY-NNNNNN shape so both can read one identity. */
const makeGreenId = (): string => `GRN-${new Date().getFullYear()}-${randomDigits(6)}`;

const makeReferralCode = (displayName: string | null): string => {
  const stem = (displayName ?? "").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 8);
  return stem.length >= 3 ? `${stem}${randomDigits(3)}` : `GREEN${randomAlnum(4)}`;
};

export async function getRecycler(db: D1Database, waId: string): Promise<Recycler | null> {
  return db.prepare("SELECT * FROM recyclers WHERE wa_id = ?").bind(waId).first<Recycler>();
}

export async function getByReferralCode(db: D1Database, code: string): Promise<Recycler | null> {
  return db
    .prepare("SELECT * FROM recyclers WHERE referral_code = ?")
    .bind(code.toUpperCase())
    .first<Recycler>();
}

/**
 * Create the recycler if this number is new, otherwise return the existing row.
 *
 * Racing webhooks for a first-time sender are normal (people send the code and
 * "hello" in the same breath), so this is written to be safe to call twice.
 */
export async function ensureRecycler(
  db: D1Database,
  waId: string,
  opts: { displayName?: string | null; referredBy?: string | null } = {},
): Promise<{ recycler: Recycler; created: boolean }> {
  const existing = await getRecycler(db, waId);
  if (existing) return { recycler: existing, created: false };

  const ts = now();
  const displayName = opts.displayName ?? null;

  // green_id and referral_code are both UNIQUE; retry on the astronomically
  // unlikely collision rather than failing someone's first message.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db
        .prepare(
          `INSERT INTO recyclers
             (wa_id, green_id, display_name, referral_code, referred_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(waId, makeGreenId(), displayName, makeReferralCode(displayName), opts.referredBy ?? null, ts, ts)
        .run();
      break;
    } catch (err) {
      const created = await getRecycler(db, waId);
      if (created) return { recycler: created, created: false };
      if (attempt === 4) throw err;
    }
  }

  const recycler = await getRecycler(db, waId);
  if (!recycler) throw new Error(`failed to create recycler for ${waId}`);
  return { recycler, created: true };
}

export async function setDisplayName(db: D1Database, waId: string, displayName: string): Promise<void> {
  await db
    .prepare(
      `UPDATE recyclers
          SET display_name = ?,
              referral_code = CASE WHEN referral_code LIKE 'GREEN%' THEN ? ELSE referral_code END,
              onboarded_at  = COALESCE(onboarded_at, ?),
              updated_at    = ?
        WHERE wa_id = ?`,
    )
    .bind(displayName, makeReferralCode(displayName), now(), now(), waId)
    .run();
}

export async function setHederaAccount(
  db: D1Database,
  waId: string,
  accountId: string,
  evmAddress: string | null,
  encryptedPrivateKey: string | null,
): Promise<void> {
  await db
    .prepare(
      `UPDATE recyclers
          SET hedera_account_id = ?, evm_address = ?, encrypted_private_key = ?, updated_at = ?
        WHERE wa_id = ?`,
    )
    .bind(accountId, evmAddress, encryptedPrivateKey, now(), waId)
    .run();
}

/** Credit locally and mark the amount as not-yet-settled. */
export async function creditPending(
  db: D1Database,
  waId: string,
  points: number,
  petCount: number,
): Promise<void> {
  await db
    .prepare(
      `UPDATE recyclers
          SET pending_points = pending_points + ?, lifetime_pet = lifetime_pet + ?, updated_at = ?
        WHERE wa_id = ?`,
    )
    .bind(points, petCount, now(), waId)
    .run();
}

/** Move points from pending to settled once the chain confirms. */
export async function settlePending(db: D1Database, waId: string, points: number): Promise<void> {
  await db
    .prepare(
      `UPDATE recyclers
          SET pending_points = MAX(0, pending_points - ?), points = points + ?, updated_at = ?
        WHERE wa_id = ?`,
    )
    .bind(points, points, now(), waId)
    .run();
}

export async function debitPoints(db: D1Database, waId: string, points: number): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE recyclers SET points = points - ?, updated_at = ? WHERE wa_id = ? AND points >= ?`)
    .bind(points, now(), waId, points)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export const spendableBalance = (r: Recycler): number => r.points;
export const totalBalance = (r: Recycler): number => r.points + r.pending_points;
