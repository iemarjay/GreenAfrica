import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getVenue } from '@/lib/ops/data';
import { fmtDate, hashscanTx, kg, schedule, totalGrams } from '@/lib/ops/schedule';
import { DueLabel, FillBar, SampleBadge, StageBadge, Stat } from '../../components';

export const dynamic = 'force-dynamic';

export default async function VenuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = getVenue(id);
  if (!v) notFound();

  const sched = schedule(v);
  const pickups = [...v.pickups].sort((a, b) => b.date.localeCompare(a.date));
  const avg = pickups.length ? totalGrams(v) / pickups.length : 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/ops" className="text-sm text-gray-500 hover:underline">← Venues</Link>
          <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold">
            {v.name} {v.sample && <SampleBadge />}
          </h1>
          <div className="mt-1 flex items-center gap-2 text-sm text-gray-600">
            <StageBadge stage={v.stage} />
            <span className="capitalize">{v.kind.replace('_', ' ')}</span>·<span>{v.area}</span>
            {v.contact && <>·<span>Contact: {v.contact}</span></>}
          </div>
        </div>
        {v.stage === 'active' && !v.sample && (
          <Link
            href={`/ops/pickups/new?venue=${v.id}`}
            className="rounded-md bg-primary-700 px-3 py-2 text-sm font-medium text-white hover:bg-primary-800"
          >
            Record pickup
          </Link>
        )}
      </div>

      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="PET recovered" value={pickups.length ? kg(totalGrams(v)) : '–'} />
        <Stat label="Pickups" value={String(pickups.length)} />
        <Stat label="Average pickup" value={pickups.length ? kg(avg) : '–'} />
        <Stat label="Pickup frequency" value={v.pickupEveryDays ? `${v.pickupEveryDays} days` : '–'} />
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-base font-semibold text-gray-900">Schedule</h2>
          <div className="mt-2 space-y-2 text-sm">
            <div className="flex items-center justify-between"><span className="text-gray-500">Status</span><DueLabel state={sched.state} /></div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500">Next pickup</span>
              <span>{sched.nextDue ? fmtDate(sched.nextDue) : '–'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500">Cage fill (estimate)</span>
              {sched.fillPct !== undefined ? <FillBar pct={sched.fillPct} /> : <span>–</span>}
            </div>
            <p className="pt-2 text-xs text-gray-500">
              Backup rule: if the branch reports the cage close to full, or a pickup is missed, a named backup crew
              collects within 1 day and the area is cleared at no cost.
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-base font-semibold text-gray-900">Cage</h2>
          {v.cage ? (
            <div className="mt-2 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Size</span><span>{v.cage.widthM}m × {v.cage.depthM}m</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Roofed / locked</span><span>{v.cage.roofed ? 'Yes' : 'No'} / {v.cage.locked ? 'Yes' : 'No'}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Installed</span><span>{v.cage.installedOn ? fmtDate(v.cage.installedOn) : 'Not yet'}</span></div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-gray-500">No cage agreed yet.</p>
          )}
        </div>
      </section>

      {v.notes && (
        <section className="rounded-lg border border-gray-200 bg-white p-4 text-sm">
          <h2 className="text-base font-semibold text-gray-900">Notes</h2>
          <p className="mt-1 text-gray-700">{v.notes}</p>
        </section>
      )}

      <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-4 py-3"><h2 className="text-base font-semibold text-gray-900">Pickup history</h2></div>
        {pickups.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-500">
            No pickups yet. {v.stage === 'agreed' ? 'The first pickup follows cage installation.' : ''}
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-4 py-2 font-medium">Weight</th>
                <th className="px-4 py-2 font-medium">Bags / bottles</th>
                <th className="px-4 py-2 font-medium">Crew</th>
                <th className="px-4 py-2 font-medium">On-chain record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pickups.map((p) => (
                <tr key={p.sessionId}>
                  <td className="px-4 py-3">{fmtDate(p.date)}</td>
                  <td className="px-4 py-3 tabular-nums">{kg(p.weightGrams)}</td>
                  <td className="px-4 py-3 text-gray-600">{p.bags ?? '–'} bags{p.bottleCount ? ` · ${p.bottleCount} bottles` : ''}</td>
                  <td className="px-4 py-3 text-gray-600">{p.crew}</td>
                  <td className="px-4 py-3">
                    {p.txHash ? (
                      <a href={hashscanTx(p.txHash)} target="_blank" rel="noreferrer" className="text-primary-700 hover:underline">View on HashScan</a>
                    ) : (
                      <span className="text-gray-400">{v.sample ? 'Sample, not on chain' : 'Pending'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
