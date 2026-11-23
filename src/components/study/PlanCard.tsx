import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Brain, LifeBuoy, PenLine } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SESSION_LABEL, type DayPlan } from '@/engine/dayplan';
import { cn } from '@/lib/cn';

const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Today's plan: what kind of session, and how the day's time splits between reviews, new learning and practice. */
export function PlanCard({ plan, reviewsDone, learnedToday }: { plan: DayPlan; reviewsDone: number; learnedToday: number }) {
  const navigate = useNavigate();
  const w = plan.workload;
  const reviewsLeft = plan.reviews.count;
  const rows = [
    { icon: Brain, label: 'Reviews', value: reviewsLeft ? `${reviewsLeft} planned` : reviewsDone ? `${reviewsDone} done` : 'None due', minutes: plan.reviews.minutes, done: reviewsLeft === 0 },
    { icon: BookOpen, label: 'New learning', value: plan.learning.count ? `${Math.min(learnedToday, plan.learning.count)}/${plan.learning.count} subtopics` : '—', minutes: plan.learning.minutes, done: plan.learning.count > 0 && learnedToday >= plan.learning.count },
    { icon: PenLine, label: 'Question practice', value: plan.practice.minutes ? 'Exam-style questions' : '—', minutes: plan.practice.minutes, done: false },
  ];
  return (
    <Card>
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-base-500 font-semibold">Today's plan · {plan.minutes} min</p>
            <p className="text-lg font-semibold text-base-50">{SESSION_LABEL[plan.session]}</p>
            <p className="text-xs text-base-400 mt-0.5 leading-relaxed">{plan.sessionWhy}</p>
          </div>
          {reviewsLeft > 0 && (
            <Button size="sm" onClick={() => navigate('/review/session')}>
              Start <ArrowRight size={14} />
            </Button>
          )}
        </div>
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div key={r.label} className={cn('flex items-center gap-3 rounded-xl border px-3 py-2', r.done ? 'border-accent/25 bg-accent-bg' : 'border-base-800 bg-base-850')}>
              <r.icon size={16} className={r.done ? 'text-accent' : 'text-base-400'} />
              <span className="text-sm text-base-100 flex-1">{r.label}</span>
              <span className="text-xs text-base-300 tabular-nums">{r.value}</span>
              <span className="text-xs text-base-500 tabular-nums w-12 text-right">{r.minutes ? `${r.minutes}m` : ''}</span>
            </div>
          ))}
        </div>

        {plan.inRecovery && w.recovery && (
          <div className="rounded-xl border border-info/30 bg-info/8 p-3 space-y-2">
            <p className="text-sm font-semibold text-base-50 flex items-center gap-2">
              <LifeBuoy size={15} className="text-info" /> Recovery mode
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <Fact k="Outstanding" v={`${w.backlog} reviews`} />
              <Fact k="High priority" v={`${w.highPriority}`} />
              <Fact k="Time to clear" v={`~${Math.round(w.estMinutesBacklog / 5) * 5} min total`} />
              <Fact k="Per day" v={`${w.recovery.perDay} reviews`} />
              <Fact k="Clears by" v={w.recovery.clearsOn ? nice(w.recovery.clearsOn) : 'not at this capacity'} warn={!w.recovery.clearsOn} />
              <Fact k="Safe to wait" v={`${w.safeToDefer} (recall ≥ 85%)`} />
            </div>
            <p className="text-[11px] text-base-400 leading-relaxed">
              {w.recovery.clearsOn
                ? `Most at-risk material first. The rest is spread over the next ${w.recovery.days} study days, and new learning continues alongside (${plan.learning.count} today), so the syllabus keeps moving.`
                : 'The reviews falling due are more than your available time can absorb. This is a workload problem, not a temporary dip: add study time or re-plan (see schedule below).'}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Fact({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-base-500">{k}</span>
      <span className={cn('tabular-nums text-right', warn ? 'text-warn' : 'text-base-200')}>{v}</span>
    </div>
  );
}
