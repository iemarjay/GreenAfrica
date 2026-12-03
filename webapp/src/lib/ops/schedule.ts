import type { Venue, VenueStage } from './types';

const DAY = 24 * 60 * 60 * 1000;

export const stageLabel: Record<VenueStage, string> = {
  prospect: 'Prospect',
  proposal_requested: 'Proposal requested',
  proposal_sent: 'Proposal sent',
  agreed: 'Agreed, cage pending',
  active: 'Active',
  paused: 'Paused',
};

export function totalGrams(v: Venue): number {
  return v.pickups.reduce((sum, p) => sum + p.weightGrams, 0);
}

export function lastPickup(v: Venue) {
  return [...v.pickups].sort((a, b) => b.date.localeCompare(a.date))[0];
}

export type DueState = 'not_scheduled' | 'awaiting_install' | 'ok' | 'due_soon' | 'overdue';

export interface ScheduleInfo {
  state: DueState;
  nextDue?: Date;
  daysUntil?: number;
  fillPct?: number; // rough estimate from time since last pickup
}

/** Next pickup and cage-fill estimate, from the venue's agreed frequency. */
export function schedule(v: Venue, today: Date = new Date()): ScheduleInfo {
  if (!v.pickupEveryDays) return { state: 'not_scheduled' };
  if (v.stage !== 'active') return { state: 'awaiting_install' };

  const last = lastPickup(v);
  const anchor = last ? new Date(last.date) : v.cage?.installedOn ? new Date(v.cage.installedOn) : undefined;
  if (!anchor) return { state: 'awaiting_install' };

  const nextDue = new Date(anchor.getTime() + v.pickupEveryDays * DAY);
  const daysUntil = Math.ceil((nextDue.getTime() - today.getTime()) / DAY);
  const elapsed = (today.getTime() - anchor.getTime()) / DAY;
  const fillPct = Math.min(100, Math.round((elapsed / v.pickupEveryDays) * 100));

  const state: DueState = daysUntil < 0 ? 'overdue' : daysUntil <= 3 ? 'due_soon' : 'ok';
  return { state, nextDue, daysUntil, fillPct };
}

export function kg(grams: number): string {
  return `${(grams / 1000).toLocaleString('en-NG', { maximumFractionDigits: 1 })} kg`;
}

export function fmtDate(d: string | Date): string {
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function hashscanTx(txHash: string, network = process.env.NEXT_PUBLIC_HEDERA_NETWORK || 'testnet') {
  return `https://hashscan.io/${network}/transaction/${txHash}`;
}
