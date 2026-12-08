/**
 * Offline voucher verification. Mirror of rvm_api/app/voucher.py - the two
 * files are a wire format and must be changed together.
 *
 *     [ ver:4 | device:12 | counter:16 | points:6 | day:12 ][ tag:30 ]
 *
 * 80 bits, big-endian, rendered as 16 Crockford base32 characters.
 *
 * Nothing here talks to the database. Verification proves a code was signed by
 * a machine holding the fleet secret; proving it has not already been spent is
 * the vouchers table's job, and both must pass.
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const VERSION = 1;
export const CODE_LEN = 16;
const TAG_BITS = 30n;
const DAY_BITS = 12n;
const POINTS_BITS = 6n;
const COUNTER_BITS = 16n;
const DEVICE_BITS = 12n;

const mask = (bits: bigint) => (1n << bits) - 1n;

/** 2026-01-01T00:00:00Z. Day numbers are relative to this. */
export const EPOCH_SECONDS = 1767225600;
const SECONDS_PER_DAY = 86400;

const KEY_LABEL = "greenafrica-rvm-device-v1:";

export interface VoucherClaim {
  version: number;
  deviceId: number;
  counter: number;
  points: number;
  day: number;
  /** Normalised 16-char code, no separators. */
  code: string;
}

export type VoucherError =
  | "malformed"
  | "bad_version"
  | "bad_signature"
  | "expired";

export type VoucherResult =
  | { ok: true; claim: VoucherClaim }
  | { ok: false; error: VoucherError };

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, data as BufferSource);
  return new Uint8Array(sig);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase().replace(/^0x/, "");
  if (clean.length % 2 !== 0 || /[^0-9a-f]/.test(clean)) {
    throw new Error("invalid hex");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Per-device key from the fleet root secret. The device derives the same value
 * at provisioning time, which is why a machine that has never contacted us can
 * still produce something we can check.
 */
export async function deriveDeviceKey(rootSecret: Uint8Array, deviceId: number): Promise<Uint8Array> {
  return hmac(rootSecret, enc.encode(KEY_LABEL + String(deviceId)));
}

/**
 * Normalise what a human typed. Crockford excludes I, L, O and U precisely so
 * these substitutions are unambiguous; people read 1 as I and 0 as O off a
 * small panel constantly.
 */
export function normaliseCode(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  if (cleaned.length !== CODE_LEN) return null;
  for (const ch of cleaned) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

function decodeBits(code: string): bigint {
  let value = 0n;
  for (const ch of code) {
    value = (value << 5n) | BigInt(ALPHABET.indexOf(ch));
  }
  return value;
}

/** Canonical 8-byte payload encoding - what the tag signs. */
function payloadBytes(version: number, deviceId: number, counter: number, points: number, day: number): Uint8Array {
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  view.setUint8(0, version);
  view.setUint16(1, deviceId, false);
  view.setUint16(3, counter, false);
  view.setUint8(5, points);
  view.setUint16(6, day, false);
  return out;
}

async function expectedTag(
  key: Uint8Array,
  version: number,
  deviceId: number,
  counter: number,
  points: number,
  day: number,
): Promise<number> {
  const digest = await hmac(key, payloadBytes(version, deviceId, counter, points, day));
  const view = new DataView(digest.buffer, digest.byteOffset, 4);
  // Top 30 bits of the digest. `>>> 2` keeps it unsigned.
  return view.getUint32(0, false) >>> 2;
}

/** Days since the voucher epoch. */
export function currentDay(atSeconds: number = Math.floor(Date.now() / 1000)): number {
  return Math.floor((atSeconds - EPOCH_SECONDS) / SECONDS_PER_DAY);
}

export function formatCode(code: string): string {
  return (code.match(/.{1,4}/g) ?? [code]).join("-");
}

/**
 * Verify a code's signature and freshness.
 *
 * `maxAgeDays` bounds how long a printed slip stays live; the day field is what
 * makes that enforceable without the machine ever reporting in. A voucher dated
 * in the future is treated as expired rather than accepted - that is clock skew
 * on the machine or a forgery attempt, and neither should mint.
 */
export async function verifyVoucher(
  input: string,
  rootSecret: Uint8Array,
  maxAgeDays: number,
  atSeconds?: number,
): Promise<VoucherResult> {
  const code = normaliseCode(input);
  if (code === null) return { ok: false, error: "malformed" };

  const bits = decodeBits(code);
  const tag = Number(bits & mask(TAG_BITS));
  const day = Number((bits >> TAG_BITS) & mask(DAY_BITS));
  const points = Number((bits >> (TAG_BITS + DAY_BITS)) & mask(POINTS_BITS));
  const counter = Number((bits >> (TAG_BITS + DAY_BITS + POINTS_BITS)) & mask(COUNTER_BITS));
  const deviceId = Number((bits >> (TAG_BITS + DAY_BITS + POINTS_BITS + COUNTER_BITS)) & mask(DEVICE_BITS));
  const version = Number(bits >> (TAG_BITS + DAY_BITS + POINTS_BITS + COUNTER_BITS + DEVICE_BITS));

  if (version !== VERSION) return { ok: false, error: "bad_version" };

  const key = await deriveDeviceKey(rootSecret, deviceId);
  const want = await expectedTag(key, version, deviceId, counter, points, day);
  // Both values are 30-bit numbers already in registers; there is no secret
  // string to leak a length through, and a mismatch tells an attacker nothing
  // beyond "wrong", which the reply says anyway.
  if (want !== tag) return { ok: false, error: "bad_signature" };

  const age = currentDay(atSeconds) - day;
  if (age > maxAgeDays || age < -1) return { ok: false, error: "expired" };

  return { ok: true, claim: { version, deviceId, counter, points, day, code } };
}

/**
 * Pull a candidate code out of free-form chat.
 *
 * Runs before the AI layer ever sees the message: a code is a deterministic
 * pattern and a model should not be in the path of deciding whether something
 * mints. Accepts "CLAIM A1B2-C3D4-E5F6-G7H8", a bare code, or a code buried in
 * a sentence.
 */
export function extractCode(text: string): string | null {
  const upper = text.toUpperCase();
  // 16 Crockford chars, optionally grouped by hyphens or spaces.
  const re = /\b([0-9A-HJKMNP-TV-Z][0-9A-HJKMNP-TV-Z\s-]{14,22}[0-9A-HJKMNP-TV-Z])\b/g;
  for (const match of upper.matchAll(re)) {
    const candidate = normaliseCode(match[1] ?? "");
    if (candidate) return candidate;
  }
  return null;
}
