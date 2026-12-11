import type { ApplicationStage } from '../types';

const STAGE_STYLES: Record<ApplicationStage, string> = {
  Applied: 'bg-slate-100 text-slate-700 ring-slate-200',
  Screening: 'bg-sky-50 text-sky-700 ring-sky-200',
  Interview: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  Offer: 'bg-amber-50 text-amber-800 ring-amber-200',
  Hired: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export function StageBadge({
  stage,
  rejectedFrom,
}: {
  stage: ApplicationStage;
  rejectedFrom?: string | null;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STAGE_STYLES[stage]}`}
    >
      <span>{stage}</span>
      {stage === 'Rejected' && rejectedFrom ? (
        <span className="text-[11px] opacity-75">(from {rejectedFrom})</span>
      ) : null}
    </span>
  );
}
