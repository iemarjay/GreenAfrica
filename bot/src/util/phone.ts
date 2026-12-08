/**
 * Nigerian MSISDN handling. Prefix table mirrors
 * webapp/src/lib/utils/phone.ts so both surfaces route airtime identically.
 */

export const NETWORKS: Record<string, string[]> = {
  MTN: ["0703", "0706", "0803", "0806", "0810", "0813", "0814", "0816", "0903", "0906", "0913", "0916"],
  GLO: ["0705", "0805", "0807", "0811", "0815", "0905", "0915"],
  AIRTEL: ["0701", "0708", "0802", "0808", "0812", "0901", "0902", "0904", "0907", "0912"],
  "9MOBILE": ["0809", "0817", "0818", "0908", "0909"],
  NTEL: ["0804"],
};

/** Normalise to local 11-digit form (0XXXXXXXXXX), which is what the provider wants. */
export function toLocal(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.length === 10 && !digits.startsWith("0")) return `0${digits}`;
  return digits;
}

export function detectNetwork(phone: string): string | null {
  const local = toLocal(phone);
  if (local.length !== 11 || !local.startsWith("0")) return null;
  const prefix = local.slice(0, 4);
  for (const [network, prefixes] of Object.entries(NETWORKS)) {
    if (prefixes.includes(prefix)) return network;
  }
  return null;
}

export const isValidNigerianPhone = (phone: string): boolean => detectNetwork(phone) !== null;

/** WhatsApp gives us 234..., which is already the sender's own number. */
export const waIdToLocal = (waId: string): string => toLocal(waId);
