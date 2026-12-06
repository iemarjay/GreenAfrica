import { Suspense } from 'react';
import { venues } from '@/lib/ops/data';
import { PickupForm } from './PickupForm';

export default function NewPickupPage() {
  const options = venues
    .filter((v) => !v.sample)
    .map((v) => ({ id: v.id, name: v.name, active: v.stage === 'active' }));

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Record a pickup</h1>
        <p className="mt-1 text-sm text-gray-600">
          Weigh on the certified scale, photograph the reading, then record it here. The pickup goes on Hedera with
          its weight and evidence link.
        </p>
      </div>
      <Suspense>
        <PickupForm venues={options} />
      </Suspense>
    </div>
  );
}
