import { STATUS_LABEL, STATUS_ORDER, type MasteryRollup, type MasteryStatus } from '@/engine/mastery';
import { cn } from '@/lib/cn';
import { STATUS_COLOR } from '@/components/viz/colors';


export function StatusChip({ status, className }: { status: MasteryStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-[10.5px] font-medium text-base-300 whitespace-nowrap', className)}>
      <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[status], boxShadow: status === 'not-started' ? 'inset 0 0 0 1px #4a4b56' : undefined }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Stacked bar of how many subtopics are in each mastery status. */
export function MasteryBar({ r, height = 6 }: { r: MasteryRollup; height?: number }) {
  return (
    <div className="flex rounded-full overflow-hidden bg-base-800" style={{ height }}>
      {STATUS_ORDER.filter((s) => s !== 'not-started').map((s) =>
        r.count[s] ? <div key={s} title={`${STATUS_LABEL[s]}: ${r.count[s]}`} style={{ width: `${(r.count[s] / r.total) * 100}%`, background: STATUS_COLOR[s] }} /> : null,
      )}
    </div>
  );
}

export function MasteryLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {STATUS_ORDER.map((s) => (
        <StatusChip key={s} status={s} />
      ))}
    </div>
  );
}
