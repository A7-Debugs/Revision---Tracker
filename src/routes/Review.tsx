import { useNavigate } from 'react-router-dom';
import { ArrowRight, Brain, CheckCircle2, Flag } from 'lucide-react';
import { TopBar } from '@/components/layout/TopBar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { TrendBars } from '@/components/viz/Visuals';
import { scoreColor } from '@/components/viz/colors';
import { ExamSwitch } from '@/components/study/ExamSwitch';
import { useData, useDayPlan } from '@/lib/useData';
import { chapterStats, pct, reviewForecast, reviewsDoneToday, shortDate } from '@/lib/analytics';
import { OUTCOME, outcomeOf } from '@/engine/grading';
import { SECTION_BY_ID, SUBTOPIC_BY_ID } from '@/data/syllabus';

export default function Review() {
  const d = useData();
  const plan = useDayPlan(d);
  const navigate = useNavigate();
  if (!d || !plan) return null;
  const w = plan.workload;
  const queue = w.today.map((x) => ({ cardId: x.cardId, first: x.first, weak: x.weak, retention: x.priority.recall, reasons: x.priority.reasons }));
  const done = reviewsDoneToday(d);
  const recent = d.reviews.slice(-8).reverse();
  const weakIds = d.exam.subtopics.filter((t) => d.stateMap.get(t.id)?.weak && d.cardMap.has(t.id)).map((t) => t.id);
  const weakChapters = chapterStats(d).filter((c) => c.weakReason);
  const forecast = reviewForecast(d);
  const label = (id: string) => {
    const t = SUBTOPIC_BY_ID.get(id);
    if (t) return { code: t.code, title: t.title };
    const s = SECTION_BY_ID.get(id); // reviews logged before cards were per-subtopic
    return { code: s?.code ?? '', title: s?.title ?? '' };
  };

  return (
    <div className="animate-fade-in">
      <TopBar title={`${d.exam.code} review`} right={<ExamSwitch d={d} />} />
      <div className="px-4 py-3 space-y-4">
        <Card>
          <CardContent className="pt-4">
            {queue.length ? (
              <>
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-xl bg-warn/15 text-warn flex items-center justify-center">
                    <Brain size={24} />
                  </div>
                  <div className="flex-1">
                    <p className="text-lg font-bold text-base-50">{queue.length} planned today</p>
                    <p className="text-xs text-base-400">
                      ~{w.estMinutesToday} min · {done ? `${done} done today · ` : ''}most at risk of being forgotten first
                    </p>
                  </div>
                </div>
                <Button size="lg" className="w-full mt-4" onClick={() => navigate('/review/session')}>
                  Start review <ArrowRight size={16} />
                </Button>
                {w.deferred.length > 0 && (
                  <p className="text-[11px] text-base-400 mt-3 leading-relaxed">
                    {w.backlog} due in total. {w.deferred.length} lower-priority reviews are spread over the next {w.recovery?.days ?? 1} study days so new learning can
                    continue{w.safeToDefer ? `; ${w.safeToDefer} are still above 85% recall and safe to wait` : ''}.
                  </p>
                )}
              </>
            ) : (
              <div className="flex items-center gap-3">
                <CheckCircle2 size={28} className="text-accent" />
                <div>
                  <p className="font-semibold text-base-50">{w.deferred.length ? "Today's reviews done" : 'All caught up'}</p>
                  <p className="text-xs text-base-400">
                    {done ? `${done} reviewed today. ` : ''}
                    {w.deferred.length ? `${w.deferred.length} more are scheduled over the coming days.` : 'Each subtopic comes back just before you would forget it.'}
                  </p>
                  {w.deferred.length > 0 && (
                    <Button size="sm" variant="secondary" className="mt-2" onClick={() => navigate('/review/session?extra=1')}>
                      I have time: review more
                    </Button>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {(weakIds.length > 0 || weakChapters.length > 0) && (
          <Card className="border-warn/30">
            <CardHeader className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Flag size={15} className="text-warn" /> Weak areas
              </CardTitle>
              {weakIds.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => navigate('/review/session?weak=1')}>
                  Drill {weakIds.length}
                </Button>
              )}
            </CardHeader>
            <CardContent className="pt-2 space-y-2">
              {weakChapters.map((c) => (
                <button
                  key={c.number}
                  onClick={() => navigate(`/review/session?chapter=${c.number}`)}
                  className="w-full flex items-center justify-between rounded-lg bg-base-850 border border-base-800 px-3 py-2 text-left"
                >
                  <span className="text-sm text-base-100 min-w-0 truncate">
                    Ch {c.number}. {c.title}
                    <span className="block text-[11px] text-warn">{c.weakReason}</span>
                  </span>
                  <ArrowRight size={14} className="text-base-400 shrink-0" />
                </button>
              ))}
              {weakIds.length > 0 && (
                <p className="text-[11px] text-base-400 leading-relaxed">
                  {weakIds.slice(0, 6).map((id) => label(id).code).join(', ')}
                  {weakIds.length > 6 ? ` +${weakIds.length - 6} more` : ''}. Flagged automatically after two struggling reviews in a row or a missed quiz question,
                  and cleared after two complete recalls in a row.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {queue.length > 0 && (
          <div className="space-y-1.5">
            {queue.slice(0, 30).map((q) => {
              const l = label(q.cardId);
              return (
                <div key={q.cardId} className="flex items-center gap-3 rounded-xl bg-base-900 border border-base-800 px-3 py-2.5">
                  <span className="text-xs text-base-400 tabular-nums w-12 shrink-0">{l.code}</span>
                  <span className="text-sm text-base-100 flex-1 truncate">{l.title}</span>
                  {q.weak && <Badge variant="warn">Weak</Badge>}
                  {q.first ? (
                    <Badge variant="info">First</Badge>
                  ) : (
                    <span className="text-xs font-semibold tabular-nums" style={{ color: scoreColor((q.retention ?? 0) * 100) }}>
                      {pct(q.retention)}
                    </span>
                  )}
                </div>
              );
            })}
            {queue.length > 30 && <p className="text-xs text-base-500 text-center">+{queue.length - 30} more</p>}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Review load — next 14 days</CardTitle>
            <p className="text-xs text-base-400">
              Subtopics falling due each day (~{plan.schedule.calibration.minutesPerReview.toFixed(1)} min each, from your log). Busiest: {forecast.slice(1).reduce((a, b) => (b.reviews > a.reviews ? b : a)).label} with{' '}
              {Math.max(...forecast.slice(1).map((f) => f.reviews))}. Get ahead before a shift day by reviewing early.
            </p>
          </CardHeader>
          <CardContent className="pt-2">
            <TrendBars data={forecast} dataKey="reviews" color="#6ea8fe" />
          </CardContent>
        </Card>

        {recent.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Recent reviews</CardTitle>
            </CardHeader>
            <CardContent className="pt-2 space-y-1.5">
              {recent.map((r) => {
                const l = label(r.cardId);
                return (
                  <div key={r.id} className="flex items-center gap-2 text-sm">
                    <span className="text-base-500 text-xs w-14 shrink-0">{shortDate(r.date)}</span>
                    <span className="text-base-200 flex-1 truncate">
                      {l.code} {l.title}
                    </span>
                    <span className={r.rating === 1 ? 'text-danger' : r.rating === 2 ? 'text-warn' : 'text-accent'}>{OUTCOME[outcomeOf(r)].label}</span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        <div className="rounded-xl border border-base-800 p-3 text-xs text-base-400 leading-relaxed space-y-1.5">
          <p className="text-base-200 font-semibold">How a review works</p>
          <p>1. You see one subtopic. Without looking, recall it (AA) or work it (TX).</p>
          <p>2. Open the Study Hub page and check.</p>
          <p>
            3. Rate it honestly: <span className="text-danger">Incorrect</span> if you had to look, <span className="text-warn">Partial</span> if key points were missing,
            Difficult if it was all there but hard work. Incorrect items are re-learned and re-tested in the same session.</p>
        </div>
      </div>
    </div>
  );
}
