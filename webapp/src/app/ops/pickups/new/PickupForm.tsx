'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { auth } from '@/lib/firebase/config';
import { recordVenuePickup, type RecordPickupResult } from '@/actions/ops';
import { hashscanTx } from '@/lib/ops/schedule';

interface Option {
  id: string;
  name: string;
  active: boolean;
}

export function PickupForm({ venues }: { venues: Option[] }) {
  const params = useSearchParams();
  const { user } = useAuth();
  const [venueId, setVenueId] = useState(params.get('venue') ?? venues.find((v) => v.active)?.id ?? venues[0]?.id ?? '');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [weightKg, setWeightKg] = useState('');
  const [bags, setBags] = useState('');
  const [bottleCount, setBottleCount] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RecordPickupResult | null>(null);

  const selected = venues.find((v) => v.id === venueId);
  const canSubmit = !!user && !!selected?.active && Number(weightKg) > 0 && evidenceUrl.length > 0 && !busy;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    setResult(null);
    try {
      const current = auth.currentUser;
      if (!current) throw new Error('Not signed in');
      const idToken = await current.getIdToken();
      const res = await recordVenuePickup(idToken, {
        venueId,
        date,
        weightKg: Number(weightKg),
        bags: bags ? Number(bags) : undefined,
        bottleCount: bottleCount ? Number(bottleCount) : undefined,
        evidenceUrl,
      });
      setResult(res);
    } catch (err) {
      setResult({ success: false, error: err instanceof Error ? err.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-none';

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-gray-200 bg-white p-5">
      {!user && (
        <p className="rounded-md bg-warning-50 px-3 py-2 text-sm text-warning-800">
          Sign in with an ops staff account to record pickups.
        </p>
      )}

      <label className="block text-sm">
        <span className="font-medium">Venue</span>
        <select className={input} value={venueId} onChange={(e) => setVenueId(e.target.value)}>
          {venues.map((v) => (
            <option key={v.id} value={v.id} disabled={!v.active}>
              {v.name}{v.active ? '' : ' (not active yet)'}
            </option>
          ))}
        </select>
        {selected && !selected.active && (
          <span className="mt-1 block text-xs text-warning-700">Pickups open once the cage is installed.</span>
        )}
      </label>

      <div className="grid grid-cols-2 gap-4">
        <label className="block text-sm">
          <span className="font-medium">Date</span>
          <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Weight (kg)</span>
          <input type="number" step="0.1" min="0" className={input} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="From the certified scale" />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Bags</span>
          <input type="number" min="0" className={input} value={bags} onChange={(e) => setBags(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Bottle count (optional)</span>
          <input type="number" min="0" className={input} value={bottleCount} onChange={(e) => setBottleCount(e.target.value)} />
        </label>
      </div>

      <label className="block text-sm">
        <span className="font-medium">Scale photo or video link</span>
        <input type="url" className={input} value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://" />
      </label>

      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full rounded-md bg-primary-700 px-4 py-2 text-sm font-medium text-white hover:bg-primary-800 disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {busy ? 'Recording on Hedera…' : 'Record pickup on chain'}
      </button>

      {result?.success && result.transactionHash && (
        <p className="rounded-md bg-success-50 px-3 py-2 text-sm text-success-800">
          Recorded.{' '}
          <a href={hashscanTx(result.transactionHash)} target="_blank" rel="noreferrer" className="underline">
            View on HashScan
          </a>
        </p>
      )}
      {result && !result.success && (
        <p className="rounded-md bg-error-50 px-3 py-2 text-sm text-error-800">{result.error}</p>
      )}
    </form>
  );
}
