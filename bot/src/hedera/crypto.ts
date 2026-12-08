/**
 * At-rest encryption for recycler private keys.
 *
 * AES-GCM rather than the webapp's aes-256-ctr: CTR is unauthenticated, so a
 * tampered ciphertext decrypts to attacker-chosen bytes instead of failing.
 *
 * Consequence worth knowing: blobs written here are NOT readable by
 * webapp/src/lib/hedera/key-management.ts and vice versa. Accounts the bot
 * creates are the bot's to custody; migrating an existing webapp user's key
 * means decrypting there and re-encrypting here.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const IV_BYTES = 12;

async function aesKey(secretHex: string): Promise<CryptoKey> {
  // PBKDF2 over the configured secret: WebCrypto has no scrypt, and a raw
  // import would silently accept a short, low-entropy secret.
  const base = await crypto.subtle.importKey("raw", enc.encode(secretHex), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode("greenafrica-bot-v1"), iterations: 100_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const toB64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string): Uint8Array =>
  Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export async function encryptSecret(plaintext: string, secretHex: string): Promise<string> {
  const key = await aesKey(secretHex);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plaintext));
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ct), iv.length);
  return toB64(combined);
}

export async function decryptSecret(payload: string, secretHex: string): Promise<string> {
  const key = await aesKey(secretHex);
  const combined = fromB64(payload);
  if (combined.length <= IV_BYTES) throw new Error("encrypted payload too short");
  const iv = combined.subarray(0, IV_BYTES);
  const ct = combined.subarray(IV_BYTES);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return dec.decode(pt);
}
