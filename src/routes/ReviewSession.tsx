import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ExternalLink, Flag, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { examSlice, useData, useDayPlan, type AppData } from '@/lib/useData';
import { rateCard, toggleWeak } from '@/lib/actions';
import { queueFor, pct } from '@/lib/analytics';
import { cardRetention, formatInterval, isReviewed, schedule, targetRetention } from '@/lib/srs';
import { OUTCOMES, OUTCOME } from '@/engine/grading';
import { STATUS_TEXT } from '@/engine/planner';
import type { DayPlan } from '@/engine/dayplan';
import type { Confidence, Outcome } from '@/lib/types';
import { examOf, hubUrl, SECTION_BY_ID, SUBTOPIC_BY_ID, type ExamId } from '@/data/syllabus';
import { cn } from '@/lib/cn';

export default function ReviewSession() {
  const d = useData();
  const plan = useDayPlan(d);
  const { search } = useLocation();
  if (!d || !plan) return null;
  // Keyed by the URL so "review more" starts a fresh session.
  return <Session key={search} d={d} plan={plan} />;
}

const OUTCOME_STYLE: Record<Outcome, string> = {
  incorrect: 'bg-danger/12 border-danger/40 text-danger',
  partial: 'bg-warn/10 border-warn/35 text-warn',
  difficult: 'bg-base-850 border-base-600 text-base-100',
  complete: 'bg-accent-bg border-accent/45 text-accent',
  easy: 'bg-info/12 border-info/40 text-info',
};

/**
 * Which cards to review, from the URL:
 *   (none)          today's planned reviews (fits your time; highest priority first)
 *   ?extra=1        the next batch of deferred reviews, for when you have time to spare
 *   ?exam=tx        due reviews of another exam
 *   ?section=<id>   every learned subtopic in a section    ?chapter=<n>  every learned subtopic in a chapter (weak first)
 *   ?weak=1         every weak, learned subtopic
 */
function pickCards(d: AppData, plan: DayPlan, params: URLSearchParams): string[] {
  const examId = (params.get('exam') as ExamId | null) ?? d.exam.id;
  const sl = examSlice(d, examId);
  const learnedCards = (ids: string[]) => ids.filter((id) => sl.cardMap.has(id));
  const weakFirst = (ids: string[]) => [...ids].sort((a, b) => Number(!!sl.stateMap.get(b)?.weak) - Number(!!sl.stateMap.get(a)?.weak));
  const section = params.get('section');
  if (section) return learnedCards(SECTION_BY_ID.get(section)?.subtopics.map((t) => t.id) ?? []);
  const chapter = params.get('chapter');
  if (chapter) return weakFirst(learnedCards(examOf(examId).chapterByNumber.get(Number(chapter))?.sections.flatMap((s) => s.subtopics.map((t) => t.id)) ?? []));
  if (params.get('weak')) return learnedCards(examOf(examId).subtopics.filter((t) => sl.stateMap.get(t.id)?.weak).map((t) => t.id));
  if (examId !== d.exam.id) return queueFor(sl.cardMap, sl.stateMap, d.today).map((q) => q.cardId);
  if (params.get('extra')) return plan.workload.deferred.slice(0, Math.max(5, plan.workload.capacityToday)).map((x) => x.cardId);
  return plan.workload.today.map((x) => x.cardId);
}

/** Up to this many subtopics of one section are reviewed together on one screen. */
const MAX_GROUP = 6;

interface Unit {
  ids: string[];
  retest: boolean;
}

/** Consecutive subtopics from the same section become one unit (recall the topic once, grade each subtopic). */
function toUnits(ids: string[]): Unit[] {
  const units: Unit[] = [];
  for (const id of ids) {
    const sec = SUBTOPIC_BY_ID.get(id)?.sectionId;
    const last = units.at(-1);
    if (last && last.ids.length < MAX_GROUP && SUBTOPIC_BY_ID.get(last.ids[0])?.sectionId === sec) last.ids.push(id);
    else units.push({ ids: [id], retest: false });
  }
  return units;
}

interface Done {
  id: string;
  outcome: Outcome;
  confidence: Confidence;
  ms: number;
  retest: boolean;
}

function Session({ d, plan }: { d: AppData; plan: DayPlan }) {
  const [params] = useSearchParams();
  // Snapshot once so ratings don't reshuffle the list mid-session. Incorrect items are appended once for a re-test.
  const [queue, setQueue] = useState<Unit[]>(() => toUnits(pickCards(d, plan, params)));
  const [idx, setIdx] = useState(0);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [relearn, setRelearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done[]>([]);
  const shownAt = useRef(Date.now());
  const recallMs = useRef(0);

  useEffect(() => {
    shownAt.current = Date.now();
  }, [idx]);

  if (idx >= queue.length) return <Summary d={d} plan={plan} done={done} />;

  const unit = queue[idx];
  const totalItems = queue.reduce((a, u) => a + u.ids.length, 0);
  const progress = queue.slice(0, idx).reduce((a, u) => a + u.ids.length, 0);
  const header = (
    <header className="sticky top-0 z-20 bg-base-950/90 backdrop-blur-lg border-b border-base-800 safe-top">
      <div className="mx-auto max-w-lg flex items-center gap-3 h-14 px-3">
        <button onClick={() => setIdx(queue.length)} className="h-9 w-9 flex items-center justify-center rounded-lg text-base-300 hover:bg-base-800" aria-label="End session">
          <X size={20} />
        </button>
        <div className="flex-1 h-1.5 rounded-full bg-base-800 overflow-hidden">
          <div className="h-full bg-accent transition-all" style={{ width: `${(progress / totalItems) * 100}%` }} />
        </div>
        <span className="text-xs text-base-400 tabular-nums w-14 text-right">
          {progress + 1}/{totalItems}
        </span>
      </div>
    </header>
  );

  if (unit.ids.length > 1)
    return (
      <GroupStep
        key={`${idx}-${unit.ids.join()}`}
        d={d}
        ids={unit.ids}
        header={header}
        onDone={(results, retests) => {
          setDone((x) => [...x, ...results]);
          if (retests.length) setQueue((q) => [...q, ...retests.map((r) => ({ ids: [r], retest: true }))]);
          setIdx((i) => i + 1);
        }}
      />
    );

  const id = unit.ids[0];
  const retest = unit.retest;
  const t = SUBTOPIC_BY_ID.get(id)!;
  const sec = SECTION_BY_ID.get(t.sectionId)!;
  const exam = examOf(t.exam);
  const ch = exam.chapterByNumber.get(t.chapter)!;
  const card = d.allCards.find((c) => c.id === t.id) ?? null;
  const reviewed = card && isReviewed(card);
  const weak = !!d.allStates.find((x) => x.id === t.id)?.weak;
  const ctx = { today: d.today, examDate: d.settings.exams[t.exam].examDate, desiredRetention: targetRetention(d.settings, d.settings.exams[t.exam].examDate, d.today) };
  const quiz = ch.resources.find((r) => r.label.startsWith('Summary'));
  const practice = exam.reviewMode === 'practice';
  const revealed = confidence !== null;

  const reveal = (c: Confidence) => {
    recallMs.current = Date.now() - shownAt.current;
    setConfidence(c);
  };

  const rate = async (o: Outcome) => {
    if (busy || !confidence) return;
    setBusy(true);
    try {
      await rateCard(t.id, o, d.settings, { confidence, recallMs: recallMs.current });
      setDone((x) => [...x, { id: t.id, outcome: o, confidence, ms: recallMs.current, retest }]);
      if (OUTCOME[o].relearn && !retest) {
        // Re-learn now, then test it again at the end of this session.
        setQueue((q) => [...q, { ids: [t.id], retest: true }]);
        setRelearn(true);
      } else next();
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    setRelearn(false);
    setConfidence(null);
    setIdx((i) => i + 1);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-base-950">
      {header}

      <main className="flex-1 mx-auto w-full max-w-lg px-4 py-5 space-y-4 animate-fade-in" key={`${t.id}-${retest}`}>
        <div>
          <p className="text-xs text-base-400">
            {exam.code} · Ch {ch.number} · {sec.code} {sec.title}
          </p>
          <h1 className="text-2xl font-bold text-base-50 mt-1">
            <span className="text-base-500 mr-2 tabular-nums">{t.code}</span>
            {t.title}
          </h1>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {retest ? <Badge variant="warn">Re-test</Badge> : reviewed ? <Badge variant="neutral">Recall now ~{pct(cardRetention(card, d.today))}</Badge> : <Badge variant="info">First review</Badge>}
            {weak && <Badge variant="warn">Weak</Badge>}
            {card && card.lapses > 0 && <Badge variant="danger">Forgotten {card.lapses}×</Badge>}
          </div>
        </div>

        {relearn ? (
          <div className="rounded-2xl bg-danger/8 border border-danger/30 p-4 space-y-3">
            <p className="text-sm font-semibold text-base-50 flex items-center gap-2">
              <RotateCcw size={15} className="text-danger" /> Re-learn it now
            </p>
            <p className="text-sm text-base-300 leading-relaxed">
              Read it again on the Study Hub, then close it and say the key points out loud. It comes back at the end of this session for a second try,
              and again tomorrow.
            </p>
            <a href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-100">
              Open {t.code} on the Study Hub <ExternalLink size={14} />
            </a>
          </div>
        ) : (
          <div className="rounded-2xl bg-base-900 border border-base-800 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-base-500 mb-2">{revealed ? 'Check it' : practice ? 'Work it from memory' : 'Recall it'}</p>
            {!revealed ? (
              <p className="text-sm text-base-300 leading-relaxed">
                {practice
                  ? 'Without notes, write the pro-forma or rule for this subtopic and work a quick example. Marks in this exam come from doing the computation.'
                  : "Say or write it without looking: the definition, the ISA or rule, who's responsible, typical procedures, an example."}
              </p>
            ) : (
              <div className="space-y-2">
                <a href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-100">
                  Open {t.code} on the Study Hub <ExternalLink size={14} />
                </a>
                <button
                  onClick={() => toggleWeak(t.id)}
                  className={cn('w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm', weak ? 'bg-warn/15 border-warn/40 text-warn' : 'bg-base-850 border-base-700 text-base-300')}
                >
                  {weak ? 'Flagged as weak (tap to clear)' : 'Flag as weak'} <Flag size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {(revealed || practice) && quiz && !relearn && (
          <a href={quiz.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-200">
            Chapter {ch.number} flashcards & quiz <ExternalLink size={14} />
          </a>
        )}
      </main>

      <footer className="sticky bottom-0 bg-base-950/95 backdrop-blur border-t border-base-800 safe-bottom">
        <div className="mx-auto max-w-lg px-4 py-3">
          {relearn ? (
            <Button size="lg" className="w-full" onClick={next}>
              Re-read it — continue <ArrowRight size={16} />
            </Button>
          ) : !revealed ? (
            <>
              <p className="text-[11px] text-base-500 text-center mb-2">When you've recalled it, how sure are you?</p>
              <div className="grid grid-cols-2 gap-2">
                <Button size="lg" variant="secondary" onClick={() => reveal('unsure')}>
                  Not sure — check
                </Button>
                <Button size="lg" onClick={() => reveal('sure')}>
                  Sure — check
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-5 gap-1.5">
                {OUTCOMES.map((o) => {
                  const iv = schedule(card, o.grade, ctx, o.intervalFactor).interval;
                  return (
                    <button
                      key={o.id}
                      disabled={busy}
                      onClick={() => rate(o.id)}
                      className={cn('rounded-xl border py-2 px-0.5 text-center active:scale-95 transition-transform disabled:opacity-50', OUTCOME_STYLE[o.id])}
                    >
                      <span className="block text-[12.5px] font-bold leading-tight">{o.label}</span>
                      <span className="block text-[10.5px] opacity-80 tabular-nums">{formatInterval(iv)}</span>
                      <span className="block text-[9px] leading-tight opacity-75 mt-0.5">{o.hint}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10.5px] text-base-500 text-center mt-2">Missed key points? That's Partial. Had to look? Incorrect. Honest answers keep the schedule right.</p>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}

/** End-of-session debrief: what you did, what improved, what's weak, what next, and whether you're on track. */
function Summary({ d, plan, done }: { d: AppData; plan: DayPlan; done: Done[] }) {
  const navigate = useNavigate();
  const first = done.filter((x) => !x.retest);
  const n = first.length;
  const good = first.filter((x) => x.outcome === 'complete' || x.outcome === 'easy').length;
  const missed = [...new Set(first.filter((x) => x.outcome === 'incorrect' || x.outcome === 'partial').map((x) => x.id))];
  const fixed = done.filter((x) => x.retest && x.outcome !== 'incorrect').length;
  const sure = first.filter((x) => x.confidence === 'sure');
  const sureWrong = sure.filter((x) => x.outcome === 'incorrect' || x.outcome === 'partial').length;
  const avgSec = n ? Math.max(1, Math.round(first.reduce((a, x) => a + x.ms, 0) / n / 1000)) : 0;
  const deferred = plan.workload.deferred.length;
  const learnLeft = Math.max(0, plan.learning.count - d.states.filter((s) => s.learnedAt === d.today).length);

  return (
    <div className="min-h-dvh bg-base-950 px-5 py-8 max-w-lg mx-auto animate-fade-in space-y-5 safe-top">
      <div>
        <p className="text-xs uppercase tracking-wide text-base-500 font-semibold">Session complete</p>
        <h1 className="text-2xl font-bold text-base-50 mt-1">{n ? `${n} reviewed · ${Math.round((good / n) * 100)}% recalled fully` : 'Nothing reviewed'}</h1>
      </div>

      {n > 0 && (
        <section className="space-y-2 text-sm">
          <Row label="Accomplished" text={`${n} subtopics retrieved from memory, about ${avgSec}s each to recall.`} />
          <Row label="Improved" text={fixed ? `${fixed} missed item${fixed > 1 ? 's' : ''} recalled on re-test.` : good ? `${good} pushed to longer intervals.` : 'Every attempt strengthens the memory, even a miss.'} />
          <Row
            label="Still weak"
            text={missed.length ? missed.map((id) => SUBTOPIC_BY_ID.get(id)?.code).join(', ') + ' — back tomorrow.' : 'Nothing missed this session.'}
            tone={missed.length ? 'warn' : undefined}
          />
          {sure.length >= 3 && sureWrong > 0 && (
            <Row label="Calibration" text={`${sureWrong} of ${sure.length} answers you were sure about had gaps. Slow down on those topics.`} tone="warn" />
          )}
          <Row
            label="Next"
            text={
              deferred > 0
                ? `${deferred} lower-priority reviews are spread over the coming days.${learnLeft ? ` Now learn ${learnLeft} new subtopic${learnLeft > 1 ? 's' : ''}.` : ''}`
                : learnLeft
                  ? `Learn ${learnLeft} new subtopic${learnLeft > 1 ? 's' : ''} from today's plan.`
                  : plan.practice.minutes >= 15
                    ? `${plan.practice.minutes} minutes of question practice.`
                    : "You're done for today."
            }
          />
          <Row label="On track?" text={`${STATUS_TEXT[plan.schedule.status]}. ${plan.schedule.headline}`} tone={['at-risk', 'significantly-behind'].includes(plan.schedule.status) ? 'warn' : undefined} />
        </section>
      )}

      <div className="grid gap-2">
        <Button size="lg" onClick={() => navigate('/', { replace: true })}>
          Back to today
        </Button>
        {deferred > 0 && (
          <Button size="lg" variant="secondary" onClick={() => navigate('/review/session?extra=1', { replace: true })}>
            I have time — review {Math.min(deferred, Math.max(5, plan.workload.capacityToday))} more
          </Button>
        )}
      </div>
    </div>
  );
}

function Row({ label, text, tone }: { label: string; text: string; tone?: 'warn' }) {
  return (
    <div className="rounded-xl bg-base-900 border border-base-800 px-3.5 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-base-500 font-semibold">{label}</p>
      <p className={cn('mt-0.5 leading-relaxed', tone === 'warn' ? 'text-warn' : 'text-base-200')}>{text}</p>
    </div>
  );
}

const SHORT: Record<Outcome, string> = { incorrect: 'Incorrect', partial: 'Partial', difficult: 'Difficult', complete: 'Complete', easy: 'Easy' };

/** Selected grade in a topic review: a solid fill so the choice reads at a glance. */
const SELECTED: Record<Outcome, string> = {
  incorrect: 'bg-danger border-danger text-base-950',
  partial: 'bg-warn border-warn text-base-950',
  difficult: 'bg-base-200 border-base-200 text-base-950',
  complete: 'bg-accent border-accent text-base-950',
  easy: 'bg-info border-info text-base-950',
};

/**
 * Topic review: the due subtopics of one section on one screen. You recall the whole topic once (shared context,
 * one look-up), then grade each subtopic separately, so each keeps its own schedule. Faster than separate cards,
 * without a section card's weakest-subtopic-sets-the-pace penalty.
 */
function GroupStep({
  d,
  ids,
  header,
  onDone,
}: {
  d: AppData;
  ids: string[];
  header: React.ReactNode;
  onDone: (results: Done[], retests: string[]) => void;
}) {
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [grades, setGrades] = useState<Record<string, Outcome>>({});
  const [phase, setPhase] = useState<'recall' | 'grade' | 'relearn'>('recall');
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState<string[]>([]);
  const [results, setResults] = useState<Done[]>([]);
  const shownAt = useRef(Date.now());
  const recallMs = useRef(0);

  const first = SUBTOPIC_BY_ID.get(ids[0])!;
  const sec = SECTION_BY_ID.get(first.sectionId)!;
  const exam = examOf(first.exam);
  const ch = exam.chapterByNumber.get(first.chapter)!;
  const practice = exam.reviewMode === 'practice';
  const allGraded = ids.every((id) => grades[id]);

  const save = async (final: Record<string, Outcome>) => {
    if (busy || !confidence) return;
    setBusy(true);
    try {
      const per = recallMs.current / ids.length;
      const out: Done[] = [];
      for (const id of ids) {
        await rateCard(id, final[id], d.settings, { confidence, recallMs: per });
        out.push({ id, outcome: final[id], confidence, ms: per, retest: false });
      }
      const wrong = ids.filter((id) => OUTCOME[final[id]].relearn);
      setResults(out);
      if (wrong.length) {
        setMissed(wrong);
        setPhase('relearn');
      } else onDone(out, []);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-base-950">
      {header}
      <main className="flex-1 mx-auto w-full max-w-lg px-4 py-5 space-y-4 animate-fade-in">
        <div>
          <p className="text-xs text-base-400">
            {exam.code} · Ch {ch.number} · Topic review · {ids.length} subtopics
          </p>
          <h1 className="text-2xl font-bold text-base-50 mt-1">
            <span className="text-base-500 mr-2 tabular-nums">{sec.code}</span>
            {sec.title}
          </h1>
        </div>

        {phase === 'recall' && (
          <div className="rounded-2xl bg-base-900 border border-base-800 p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-base-500">{practice ? 'Work each from memory' : 'Recall each of these'}</p>
            <div className="space-y-1.5">
              {ids.map((id) => {
                const t = SUBTOPIC_BY_ID.get(id)!;
                const weak = d.allStates.find((x) => x.id === id)?.weak;
                return (
                  <p key={id} className="text-sm text-base-100">
                    <span className="text-base-500 tabular-nums mr-2">{t.code}</span>
                    {t.title}
                    {weak && <span className="ml-2 text-[10.5px] text-warn">weak</span>}
                  </p>
                );
              })}
            </div>
            <p className="text-xs text-base-400 leading-relaxed">
              {practice
                ? 'Write the pro-forma or rule for each and work a quick example, then check.'
                : 'Go through them in order, saying or writing the key points of each without looking. How they connect counts too.'}
            </p>
          </div>
        )}

        {phase === 'grade' && (
          <div className="space-y-2.5">
            {ids.map((id) => {
              const t = SUBTOPIC_BY_ID.get(id)!;
              return (
                <div key={id} className="rounded-2xl bg-base-900 border border-base-800 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <p className="text-sm text-base-100 flex-1">
                      <span className="text-base-500 tabular-nums mr-2">{t.code}</span>
                      {t.title}
                    </p>
                    <a href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="h-7 w-7 shrink-0 flex items-center justify-center rounded-md text-base-300" aria-label="Open on Study Hub">
                      <ExternalLink size={14} />
                    </a>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {OUTCOMES.map((o) => (
                      <button
                        key={o.id}
                        onClick={() => setGrades((g) => ({ ...g, [id]: o.id }))}
                        className={cn(
                          'rounded-lg border py-1.5 text-[11px] font-semibold transition-colors',
                          grades[id] === o.id ? SELECTED[o.id] : 'bg-base-850 border-base-800 text-base-400',
                        )}
                        aria-pressed={grades[id] === o.id}
                      >
                        {SHORT[o.id]}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            <p className="text-[10.5px] text-base-500 text-center">Partial = some key points missing · Incorrect = had to look · Difficult = all there, hard work</p>
          </div>
        )}

        {phase === 'relearn' && (
          <div className="rounded-2xl bg-danger/8 border border-danger/30 p-4 space-y-3">
            <p className="text-sm font-semibold text-base-50 flex items-center gap-2">
              <RotateCcw size={15} className="text-danger" /> Re-learn {missed.length > 1 ? 'these' : 'this'} now
            </p>
            <p className="text-sm text-base-300 leading-relaxed">Read again, close, say the key points. Each comes back at the end of this session for a second try.</p>
            {missed.map((id) => {
              const t = SUBTOPIC_BY_ID.get(id)!;
              return (
                <a key={id} href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-100">
                  {t.code} {t.title} <ExternalLink size={14} className="shrink-0" />
                </a>
              );
            })}
          </div>
        )}
      </main>

      <footer className="sticky bottom-0 bg-base-950/95 backdrop-blur border-t border-base-800 safe-bottom">
        <div className="mx-auto max-w-lg px-4 py-3">
          {phase === 'recall' && (
            <>
              <p className="text-[11px] text-base-500 text-center mb-2">When you've been through them all, how sure are you?</p>
              <div className="grid grid-cols-2 gap-2">
                {(['unsure', 'sure'] as Confidence[]).map((c) => (
                  <Button
                    key={c}
                    size="lg"
                    variant={c === 'sure' ? 'primary' : 'secondary'}
                    onClick={() => {
                      recallMs.current = Date.now() - shownAt.current;
                      setConfidence(c);
                      setPhase('grade');
                    }}
                  >
                    {c === 'sure' ? 'Sure — check' : 'Not sure — check'}
                  </Button>
                ))}
              </div>
            </>
          )}
          {phase === 'grade' && (
            <div className="grid grid-cols-[1fr_1.4fr] gap-2">
              <Button
                size="lg"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const all = Object.fromEntries(ids.map((id) => [id, grades[id] ?? 'complete'])) as Record<string, Outcome>;
                  setGrades(all);
                  save(all);
                }}
              >
                Rest complete
              </Button>
              <Button size="lg" disabled={!allGraded || busy} onClick={() => save(grades)}>
                Save {Object.keys(grades).length}/{ids.length}
              </Button>
            </div>
          )}
          {phase === 'relearn' && (
            <Button size="lg" className="w-full" onClick={() => onDone(results, missed)}>
              Re-read — continue <ArrowRight size={16} />
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
