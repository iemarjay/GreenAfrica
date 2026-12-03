// Venue collection model: gyms, hotels and lounges that already gather PET.
// A locked cage holds bottles between pickups; Green Africa empties it on a
// fixed schedule, weighs on a certified scale and records the pickup on chain.

export type VenueStage =
  | 'prospect'           // identified, not yet approached formally
  | 'proposal_requested' // venue asked for a written proposal
  | 'proposal_sent'
  | 'agreed'             // pilot agreed, cage not installed yet
  | 'active'             // cage installed, pickups running
  | 'paused';

export type VenueKind = 'gym' | 'hotel' | 'lounge' | 'event_centre';

export interface Cage {
  widthM: number;
  depthM: number;
  roofed: boolean;
  locked: boolean;
  installedOn?: string; // ISO date
}

export interface Pickup {
  sessionId: string;
  date: string;          // ISO date
  weightGrams: number;
  bottleCount?: number;  // when counted
  bags?: number;
  evidenceUrl?: string;  // scale photo / video
  txHash?: string;       // on-chain record (recordPickup)
  crew: string;
}

export interface Venue {
  id: string;            // also the on-chain venueId seed
  name: string;
  kind: VenueKind;
  area: string;
  stage: VenueStage;
  contact?: string;      // role, not personal details
  pickupEveryDays?: number;
  cage?: Cage;
  notes?: string;
  pickups: Pickup[];
  sample?: boolean;      // true for illustrative data only
}
