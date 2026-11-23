import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { STATUS_TEXT, type ExamSchedule, type PhaseKind, type ScheduleStatus } from '@/engine/planner';
import { cn } from '@/lib/cn';

const TONE: Record<ScheduleStatus, string> = {
  'not-started': 'text-base-300 bg-base-800',
  complete: 'text-accent bg-accent-bg',
  ahead: 'text-accent bg-accent-bg',
  'on-track': 'text-accent bg-accent-bg',
  'slightly-behind': 'text-warn bg-warn/12',
  'significantly-behind': 'text-warn bg-warn/15',
  'at-risk': 'text-danger bg-danger/12',
};

const PHASE_COLOR: Record<PhaseKind, string> = {
  learning: '#6ea8fe',
  contingency: '#4a4b56',
  practice: '#b392f0',
  final: '#e8c872',
};

const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Schedule status with the backward plan as a timeline, plus re-planning options when behind. */
export function ScheduleCard({ schedule, today, examDate }: { schedule: ExamSchedule; today: string; examDate: string }) {
  const [open, setOpen] = useState(schedule.status === 'at-risk' || schedule.status === 'significantly-behind');
  const phases = schedule.phases;
  const start = phases[0]?.from ?? today;
  const total = Math.max(1, (Date.parse(examDate) - Date.parse(start)) / 86400000);
  const todayPos = Math.min(100, Math.max(0, ((Date.parse(today) - Date.parse(start)) / 86400000 / total) * 100));
  return (
    <Card>
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <span className={cn('text-xs font-semibold rounded-full px-2.5 py-1', TONE[schedule.status])}>{STATUS_TEXT[schedule.status]}</span>
          <span className="text-[11px] text-base-500 tabular-nums">
            {schedule.pace.learned}/{schedule.pace.total} subtopics
          </span>
        </div>
        <p className="text-sm text-base-200 leading-relaxed">{schedule.headline}</p>

        <div>
          <div className="relative h-2.5 rounded-full overflow-hidden flex bg-base-800">
            {phases.map((p) => (
              <div key={p.kind} style={{ width: `${(p.days / total) * 100}%`, background: PHASE_COLOR[p.kind], opacity: 0.85 }} title={p.label} />
            ))}
          </div>
          <div className="relative h-3">
            <div className="absolute -top-3.5 w-0.5 h-4 bg-base-50 rounded" style={{ left: `calc(${todayPos}% - 1px)` }} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-base-400">
            {phases.map((p) => (
              <span key={p.kind} className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm" style={{ background: PHASE_COLOR[p.kind] }} />
                {p.label} {nice(p.from)}–{nice(p.to)}
              </span>
            ))}
          </div>
        </div>

        <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between text-xs text-base-300">
          <span>
            Needs ~{Math.round(schedule.requiredMinutes / 60)}h of learning · ~{Math.round(schedule.availableMinutes / 60)}h available by learn-by
          </span>
          <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
        </button>
        {open && (
          <div className="space-y-2 text-xs">
            <p className="text-base-400 leading-relaxed">
              Measured from your own log: ~{Math.round(schedule.calibration.minutesPerSubtopic)} min to learn a subtopic
              {schedule.calibration.fromLogs.learning ? '' : ' (default until you log more)'}, ~{schedule.calibration.minutesPerReview.toFixed(1)} min per review. 10% of learning time is held back for
              interruptions.
              {schedule.prepDays < schedule.recommendedPrepDays &&
                ` Your learn-by date leaves ${schedule.prepDays} days for practice and revision; the plan recommends ${schedule.recommendedPrepDays}, so learning is planned to end on ${nice(schedule.recommendedLearnBy)}.`}
            </p>
            {schedule.options.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-wide text-base-500 font-semibold">Options (instead of piling on tasks)</p>
                {schedule.options.map((o) => (
                  <div key={o.title} className="rounded-lg bg-base-850 border border-base-800 px-3 py-2">
                    <p className="text-sm text-base-100">{o.title}</p>
                    <p className="text-[11px] text-base-400 leading-relaxed">{o.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
