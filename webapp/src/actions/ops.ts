'use server';

import { getAuth } from 'firebase-admin/auth';
import firebaseAdminApp from '@/lib/firebase/admin';
import { recordPickupOnBlockchain } from '@/lib/ethers/client';
import { getVenue } from '@/lib/ops/data';

export interface RecordPickupInput {
  venueId: string;
  date: string;          // ISO date of the pickup
  weightKg: number;
  bottleCount?: number;
  bags?: number;
  evidenceUrl: string;   // scale photo or video, required for proof
}

export interface RecordPickupResult {
  success: boolean;
  sessionId?: string;
  transactionHash?: string;
  error?: string;
}

// Only signed-in staff on the allowlist may write to chain. Server actions are
// public endpoints, so the check lives here, not in the page.
async function requireOpsStaff(idToken: string): Promise<string> {
  const allow = (process.env.OPS_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allow.length === 0) throw new Error('Ops access is not configured (OPS_ADMIN_EMAILS)');

  const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
  const email = decoded.email?.toLowerCase();
  if (!email || !decoded.email_verified || !allow.includes(email)) {
    throw new Error('Not authorised for ops');
  }
  return email;
}

export async function recordVenuePickup(idToken: string, input: RecordPickupInput): Promise<RecordPickupResult> {
  try {
    await requireOpsStaff(idToken);

    if (process.env.OPS_CHAIN_WRITES !== 'true') {
      return { success: false, error: 'On-chain writes are switched off (set OPS_CHAIN_WRITES=true)' };
    }

    const venue = getVenue(input.venueId);
    if (!venue || venue.sample) return { success: false, error: 'Unknown venue' };
    if (venue.stage !== 'active') return { success: false, error: 'Venue is not active yet' };

    const grams = Math.round(Number(input.weightKg) * 1000);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 2_000_000) {
      return { success: false, error: 'Weight must be between 0 and 2,000 kg' };
    }
    const bottles = Math.max(0, Math.floor(Number(input.bottleCount) || 0));
    if (!/^https?:\/\//.test(input.evidenceUrl)) {
      return { success: false, error: 'Evidence must be a link to the scale photo or video' };
    }

    // Unique per pickup; the contract rejects reuse.
    const sessionId = `pickup:${venue.id}:${input.date}:${crypto.randomUUID()}`;
    const res = await recordPickupOnBlockchain(venue.id, sessionId, grams, bottles, input.evidenceUrl);
    if (!res.success) return { success: false, error: res.error };

    return { success: true, sessionId, transactionHash: res.transactionHash };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}
