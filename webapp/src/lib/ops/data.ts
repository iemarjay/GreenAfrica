import type { Venue } from './types';

// Source of venue data for the ops dashboard.
//
// Until venues move to Firestore, this file is the register. Real venues carry
// their true pipeline stage and no invented pickups. The one venue marked
// `sample: true` exists only to show how pickup history, schedules and alerts
// render, and the UI labels it as sample data everywhere.

export const venues: Venue[] = [
  {
    id: 'ifit-orchid',
    name: 'i-Fitness Orchid',
    kind: 'gym',
    area: 'Orchid Road, Lekki',
    stage: 'agreed',
    contact: 'Branch manager',
    pickupEveryDays: 30,
    cage: { widthM: 2, depthM: 3, roofed: true, locked: true },
    notes:
      'First corporate client. 1 to 2 month pilot. Branch offered a 2m x 3m space and asked for monthly pickup. Cleaners keep earning: paid per bag at a rate agreed with them. Collect within 1 day if the branch reports the cage close to full.',
    pickups: [],
  },
  {
    id: 'folix-secret-palace',
    name: 'Folix / Secret Palace',
    kind: 'lounge',
    area: 'Lekki–Epe corridor',
    stage: 'proposal_requested',
    contact: 'Managing Director (via staff)',
    notes: 'Same owner. Currently sells bottles to an existing buyer. Wants a proposal addressed to the MD.',
    pickups: [],
  },
  {
    id: 'wellborn-hotels',
    name: 'Wellborn Hotels',
    kind: 'hotel',
    area: 'Lekki–Epe corridor',
    stage: 'proposal_sent',
    contact: 'OPM',
    notes: 'Email sent to the OPM.',
    pickups: [],
  },
  {
    id: 'sample-gym',
    name: 'Sample Gym',
    kind: 'gym',
    area: 'Illustration only',
    stage: 'active',
    contact: 'Branch manager',
    pickupEveryDays: 30,
    cage: { widthM: 2, depthM: 3, roofed: true, locked: true, installedOn: '2026-08-01' },
    notes: 'Sample data to show pickup history, totals and schedule alerts. Not a real venue.',
    sample: true,
    pickups: [
      { sessionId: 'sample-0901', date: '2026-09-01', weightGrams: 18_200, bags: 9, crew: 'Team A' },
      { sessionId: 'sample-1001', date: '2026-10-01', weightGrams: 21_600, bags: 11, crew: 'Team A' },
      { sessionId: 'sample-1031', date: '2026-10-31', weightGrams: 19_900, bottleCount: 790, bags: 10, crew: 'Backup' },
    ],
  },
];

export function getVenue(id: string): Venue | undefined {
  return venues.find((v) => v.id === id);
}
