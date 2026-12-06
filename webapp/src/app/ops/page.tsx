import Link from 'next/link';
import { venues } from '@/lib/ops/data';
import { fmtDate, kg, lastPickup, schedule, totalGrams } from '@/lib/ops/schedule';
import { DueLabel, FillBar, SampleBadge, StageBadge, Stat } from './components';

export const dynamic = 'force-dynamic';

export default function OpsOverview() {
  const real = venues.filter((v) => !v.sample);
  const active = real.filter((v) => v.stage === 'active');
  const pipeline = real.filter((v) => ['proposal_requested', 'proposal_sent', 'agreed'].includes(v.stage));
  const realGrams = real.reduce((s, v) => s + totalGrams(v), 0);
  const realPickups = real.reduce((s, v) => s + v.pickups.length, 0);

  const rows = venues.map((v) => ({ v, sched: schedule(v), last: lastPickup(v) }));
  const alerts = rows.filter((r) => r.sched.state === 'overdue' || r.sched.state === 'due_soon');

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Venue collection</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-600">
          Gyms, hotels and lounges that already gather PET. A locked cage holds bottles between pickups. We empty it on a
          fixed schedule, weigh on a certified scale and record every pickup on Hedera, so the venue can prove what it
          recycled.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Active venues" value={String(active.length)} hint="Cage installed, pickups running" />
        <Stat label="In pipeline" value={String(pipeline.length)} hint="Proposal stage or agreed" />
        <Stat label="PET recovered" value={kg(realGrams)} hint="Weighed, real venues only" />
        <Stat label="Pickups recorded" value={String(realPickups)} hint="Each one on chain" />
      </section>

      {alerts.length > 0 && (
        <section className="rounded-lg border border-warning-500/40 bg-warning-50 p-4">
          <h2 className="text-sm font-semibold text-warning-800">Pickups needing attention</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {alerts.map(({ v, sched }) => (
              <li key={v.id} className="flex items-center gap-2">
                <Link href={`/ops/venues/${v.id}`} className="font-medium hover:underline">{v.name}</Link>
                {v.sample && <SampleBadge />}
                <span className="text-gray-600">
                  {sched.state === 'overdue'
                    ? `overdue by ${Math.abs(sched.daysUntil ?? 0)} days. Backup team to collect within 1 day.`
                    : `due in ${sched.daysUntil} days (${sched.nextDue ? fmtDate(sched.nextDue) : ''})`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">Venues</h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-2 font-medium">Venue</th>
              <th className="px-4 py-2 font-medium">Stage</th>
              <th className="px-4 py-2 font-medium">Schedule</th>
              <th className="px-4 py-2 font-medium">Cage fill (est.)</th>
              <th className="px-4 py-2 font-medium">Last pickup</th>
              <th className="px-4 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(({ v, sched, last }) => (
              <tr key={v.id} className={v.sample ? 'bg-gray-50/60' : ''}>
                <td className="px-4 py-3">
                  <Link href={`/ops/venues/${v.id}`} className="font-medium hover:underline">{v.name}</Link>
                  <div className="flex items-center gap-2 text-xs text-gray-500">
                    <span className="capitalize">{v.kind.replace('_', ' ')}</span>·<span>{v.area}</span>
                    {v.sample && <SampleBadge />}
                  </div>
                </td>
                <td className="px-4 py-3"><StageBadge stage={v.stage} /></td>
                <td className="px-4 py-3">
                  <DueLabel state={sched.state} />
                  {sched.nextDue && <div className="text-xs text-gray-500">Next: {fmtDate(sched.nextDue)}</div>}
                  {v.pickupEveryDays && !sched.nextDue && (
                    <div className="text-xs text-gray-500">Every {v.pickupEveryDays} days once live</div>
                  )}
                </td>
                <td className="px-4 py-3">{sched.fillPct !== undefined ? <FillBar pct={sched.fillPct} /> : <span className="text-gray-400">–</span>}</td>
                <td className="px-4 py-3 text-gray-600">{last ? fmtDate(last.date) : '–'}</td>
                <td className="px-4 py-3 text-right tabular-nums">{v.pickups.length ? kg(totalGrams(v)) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          ['1. Cage', 'Roofed, locked cage at the venue. Cleaners empty bottles before they go in, so no standing water.'],
          ['2. Pickup', 'Two-person crew on a fixed date. Sort, bag, weigh on a certified scale, photograph the reading.'],
          ['3. Proof', 'Each pickup recorded on Hedera with weight and evidence. The venue gets a link it can share.'],
        ].map(([title, body]) => (
          <div key={title} className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="font-medium">{title}</div>
            <p className="mt-1 text-sm text-gray-600">{body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
