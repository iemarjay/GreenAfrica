import type { DueState } from '@/lib/ops/schedule';
import type { VenueStage } from '@/lib/ops/types';
import { stageLabel } from '@/lib/ops/schedule';

const stageStyle: Record<VenueStage, string> = {
  prospect: 'bg-gray-100 text-gray-700',
  proposal_requested: 'bg-info-50 text-info-700',
  proposal_sent: 'bg-info-100 text-info-800',
  agreed: 'bg-warning-50 text-warning-800',
  active: 'bg-success-100 text-success-800',
  paused: 'bg-gray-200 text-gray-700',
};

export function StageBadge({ stage }: { stage: VenueStage }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${stageStyle[stage]}`}>
      {stageLabel[stage]}
    </span>
  );
}

export function SampleBadge() {
  return (
    <span className="inline-flex rounded-full border border-dashed border-gray-400 px-2 py-0.5 text-xs text-gray-600">
      Sample data
    </span>
  );
}

const dueText: Record<DueState, string> = {
  not_scheduled: 'No schedule',
  awaiting_install: 'Awaiting cage install',
  ok: 'On schedule',
  due_soon: 'Due soon',
  overdue: 'Overdue',
};

const dueStyle: Record<DueState, string> = {
  not_scheduled: 'text-gray-500',
  awaiting_install: 'text-warning-700',
  ok: 'text-success-700',
  due_soon: 'text-warning-700',
  overdue: 'text-error-700 font-semibold',
};

export function DueLabel({ state }: { state: DueState }) {
  return <span className={`text-sm ${dueStyle[state]}`}>{dueText[state]}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
    </div>
  );
}

export function FillBar({ pct }: { pct: number }) {
  const color = pct >= 90 ? 'bg-error-500' : pct >= 70 ? 'bg-warning-500' : 'bg-primary-600';
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-gray-200">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-gray-600">{pct}%</span>
    </div>
  );
}
