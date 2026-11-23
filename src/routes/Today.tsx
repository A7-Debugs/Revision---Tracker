import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Clock, ExternalLink, Flame, Plus, Sparkles, Target } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toaster';
import { MiniBar, Ring, SectionTitle } from '@/components/viz/Visuals';
import { COLORS } from '@/components/viz/colors';
import { LogStudyDialog, StudyTimer } from '@/components/study/StudyTimer';
import { InsightRow } from '@/components/study/InsightRow';
import { ExamSwitch } from '@/components/study/ExamSwitch';
import { ExamTimeline } from '@/components/study/ExamTimeline';
import { ReadAheadCard } from '@/components/study/ReadAheadCard';
import { examSlice, useData, useDayPlan } from '@/lib/useData';
import { PlanCard } from '@/components/study/PlanCard';
import { ScheduleCard } from '@/components/study/ScheduleCard';
import { addUnavailable, removeUnavailable, setLearned, toggleShortDay } from '@/lib/actions';
import { addDays } from '@/lib/id';
import { currentPhase, effectiveLevel, isDayOff, isShortDay, levelDef, minutesByDate, nextSubtopics, readAhead, SHORT_DAY_MINUTES, targetMinutes, unavailableOn } from '@/lib/plan';
import { chapterStats, fmt, insights, overview, practiceShare, PRACTICE_TARGET, queueFor, restudyList, reviewForecast, reviewsDoneToday, round1 } from '@/lib/analytics';
import { EXAMS, examOf, hubUrl, SECTION_BY_ID, SUBTOPIC_BY_ID } from '@/data/syllabus';
import { cn } from '@/lib/cn';

export default function Today() {
  const d = useData();
  const toast = useToast();
  const navigate = useNavigate();
  const [practiceOpen, setPracticeOpen] = useState(false);
  const plan = useDayPlan(d);
  if (!d || !plan) return null;

  const s = d.settings;
  const phase = currentPhase(d.plan, d.exam.id, d.today);
  const level = effectiveLevel(s, d.today);
  const target = targetMinutes(s, d.today);
  const minutes = minutesByDate(d.sessions).get(d.today) ?? 0;
  const ov = overview(d);
  const doneReviews = reviewsDoneToday(d);
  const p = plan.schedule.pace;
  const todaysLearned = d.exam.subtopics.filter((t) => d.stateMap.get(t.id)?.learnedAt === d.today).map((t) => t.id);
  const toLearn = nextSubtopics(d.exam, d.states, Math.max(0, plan.learning.count - p.learnedToday));
  const unavailableToday = unavailableOn(s, d.today);
  const tips = insights(d).slice(0, 2);
  const readAheads = EXAMS.map((e) => readAhead(s, e, d.allStates, d.today)).filter((r) => r !== null);
  // Reviews waiting in other exams you haven't sat yet (e.g. read-ahead sections).
  const otherDue = EXAMS.filter((e) => e.id !== d.exam.id && s.exams[e.id].examDate >= d.today)
    .map((e) => {
      const sl = examSlice(d, e.id);
      return { exam: e, n: queueFor(sl.cardMap, sl.stateMap, d.today).length };
    })
    .filter((x) => x.n > 0);

  const shortDay = isShortDay(s, d.today);
  const forecast = reviewForecast(d, 7);
  const ps = practiceShare(d);
  const weakChapter = chapterStats(d)
    .filter((c) => c.learned > 0)
    .sort((a, b) => Number(!!b.weakReason) - Number(!!a.weakReason) || a.readiness / Math.max(1, a.learned / a.subtopics) - b.readiness / Math.max(1, b.learned / b.subtopics))[0];
  const restudy = restudyList(d);

  const learn = async (id: string, code: string) => {
    await setLearned(id, true);
    toast(`${code} learned`);
  };

  return (
    <div className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 space-y-4 animate-fade-in">
      <header className="flex items-end justify-between pt-2">
        <div>
          <p className="text-sm text-base-400">{fmt(d.today)}{isDayOff(s, d.today) ? ' · day off' : ''}</p>
          <h1 className="text-2xl font-bold text-base-50">ACCA {d.exam.code} Revision</h1>
        </div>
        <div className="flex items-center gap-2">
          {ov.streak > 0 && (
            <Badge variant="warn" className="text-sm px-2.5 py-1">
              <Flame size={14} /> {ov.streak}
            </Badge>
          )}
          <ExamSwitch d={d} />
        </div>
      </header>

      {/* Countdown + today's target */}
      <Card>
        <CardContent className="pt-4 flex items-center gap-4">
          <Ring value={target ? minutes / target : 0} size={92} stroke={9}>
            <div className="text-center leading-tight">
              <p className="text-xl font-bold text-base-50 tabular-nums">{minutes}</p>
              <p className="text-[10px] text-base-400">/ {target} min</p>
            </div>
          </Ring>
          <div className="min-w-0 flex-1">
            <p className="text-4xl font-bold text-base-50 tabular-nums leading-none">
              {Math.max(0, ov.daysLeft)}
              <span className="text-base font-medium text-base-400 ml-1.5">days to exam</span>
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <Badge variant="accent">{phase.name}</Badge>
              {s.availability ? (
                <Badge variant="info">{target} min today</Badge>
              ) : (
                <Badge variant="info">
                  L{level} · {levelDef(level).name}
                </Badge>
              )}
            </div>
            <p className="text-xs text-base-400 mt-2 leading-snug">{phase.focus}</p>
          </div>
        </CardContent>
        <div className="px-4 pb-3 grid grid-cols-2 gap-2">
          {unavailableToday ? (
            <button
              onClick={() => removeUnavailable(s, unavailableToday.id)}
              className="col-span-2 rounded-lg border px-3 py-2 text-xs text-left bg-info/10 border-info/40 text-info"
            >
              {unavailableToday.reason}: no study planned{unavailableToday.to > d.today ? ` until ${fmt(addDays(unavailableToday.to, 1))}` : ' today'}. Streak and plan are protected. Tap to undo.
            </button>
          ) : (
            <>
              <button
                onClick={() => toggleShortDay(s, d.today)}
                className={cn('rounded-lg border px-3 py-2 text-xs text-left', shortDay ? 'bg-info/10 border-info/40 text-info' : 'bg-base-850 border-base-800 text-base-400')}
              >
                {shortDay ? `Short day (${SHORT_DAY_MINUTES} min). Tap to undo.` : `Long shift? Short day: ${SHORT_DAY_MINUTES} min`}
              </button>
              <button
                onClick={() => addUnavailable(s, d.today, d.today, 'Unwell')}
                className="rounded-lg border px-3 py-2 text-xs text-left bg-base-850 border-base-800 text-base-400"
              >
                Unwell or away? Rest today
              </button>
            </>
          )}
        </div>
      </Card>

      <ExamTimeline d={d} />

      <Card>
        <CardContent className="pt-4">
          <StudyTimer />
        </CardContent>
      </Card>

      <PlanCard plan={plan} reviewsDone={doneReviews} learnedToday={p.learnedToday} />

      {(restudy.length > 0 || otherDue.length > 0 || forecast.some((f) => f.reviews > 0)) && (
        <Card>
          <CardContent className="pt-4">
            {restudy.length > 0 && (
              <button
                onClick={() => navigate('/review/session?weak=1')}
                className="mb-3 w-full flex items-center justify-between rounded-lg bg-warn/10 border border-warn/30 px-3 py-2 text-xs text-warn"
              >
                <span>Re-study {restudy.length} subtopic{restudy.length > 1 ? 's' : ''} from missed quiz questions</span>
                <ArrowRight size={13} />
              </button>
            )}
            <div className="grid grid-cols-7 gap-1">
              {forecast.map((f, i) => {
                const max = Math.max(1, ...forecast.map((x) => x.reviews));
                return (
                  <div key={f.date} className="text-center">
                    <div className="h-8 flex items-end justify-center">
                      <div className={cn('w-full rounded-sm', i === 0 ? 'bg-warn/70' : 'bg-info/50')} style={{ height: `${Math.max(f.reviews ? 12 : 4, (f.reviews / max) * 100)}%`, opacity: f.reviews ? 1 : 0.25 }} />
                    </div>
                    <p className="text-[9.5px] text-base-500 mt-0.5 tabular-nums">{f.reviews}</p>
                    <p className="text-[9px] text-base-600">{i === 0 ? 'Due' : new Date(`${f.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}</p>
                  </div>
                );
              })}
            </div>
            <p className="text-[10.5px] text-base-500 mt-1">
              Reviews falling due over the next 7 days (before spreading). Today's plan takes the {plan.reviews.count} most important; the rest are spread out.
            </p>
            {otherDue.map((o) => (
              <button
                key={o.exam.id}
                onClick={() => navigate(`/review/session?exam=${o.exam.id}`)}
                className="mt-3 w-full flex items-center justify-between rounded-lg bg-base-850 border border-base-800 px-3 py-2 text-xs text-base-300"
              >
                <span>
                  Also due: {o.n} {o.exam.code} review{o.n > 1 ? 's' : ''} (~{Math.round(o.n * plan.schedule.calibration.minutesPerReview)} min)
                </span>
                <ArrowRight size={13} />
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      {d.exam.ready && <ScheduleCard schedule={plan.schedule} today={d.today} examDate={d.plan.examDate} />}

      {!d.exam.ready && (
        <Card>
          <CardContent className="pt-4 text-sm text-base-300 leading-relaxed">
            The {d.exam.name} syllabus hasn't been added yet. Once its chapters and subtopics are in, this is where each day's new material will appear.
          </CardContent>
        </Card>
      )}

      {/* New material */}
      {phase.newContent && p.remaining + p.learnedToday > 0 && plan.learning.count + p.learnedToday > 0 && (
        <Card>
          <CardHeader className="flex items-center justify-between">
            <CardTitle>Learn today</CardTitle>
            <span className="text-xs text-base-400 tabular-nums">
              {p.learnedToday}/{plan.learning.count} subtopics
            </span>
          </CardHeader>
          <CardContent className="pt-2">
            <p className="text-xs text-base-400 mb-3">
              {p.remaining} left · ~{round1(p.required)} per study day finishes by {fmt(d.plan.learnBy)}. Today's amount is what fits your time
              {plan.inRecovery ? ' alongside recovery reviews' : ''}.
            </p>
            <div className="space-y-1.5">
              {todaysLearned.map((id) => (
                <LearnRow key={id} id={id} done onToggle={() => setLearned(id, false)} />
              ))}
              {toLearn.map((t) => (
                <LearnRow key={t.id} id={t.id} done={false} onToggle={() => learn(t.id, t.code)} />
              ))}
            </div>
            {toLearn.length === 0 && p.learnedToday > 0 && (
              <p className="text-sm text-accent mt-3 flex items-center gap-1.5">
                <Sparkles size={14} /> Today's learning done. Extra time? Question practice on what you've learned.
              </p>
            )}
            <p className="text-[11px] text-base-500 mt-3 leading-relaxed">
              Read the subtopic on the Study Hub, close it, then write down what you remember before ticking it. Each subtopic you tick gets its first review tomorrow.
            </p>
          </CardContent>
        </Card>
      )}

      {d.exam.ready && weakChapter && (
        <Card className={cn((ps.share ?? 0) < PRACTICE_TARGET && ps.total >= 60 && 'border-danger/40')}>
          <CardHeader className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Target size={16} style={{ color: COLORS.gold }} /> Question practice
            </CardTitle>
            <span className="text-xs text-base-400 tabular-nums">{ps.sessions}/2–3 this week</span>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="flex items-baseline justify-between text-xs mb-1.5">
              <span className="text-base-400">Share of the last 7 days</span>
              <span className={cn('font-semibold tabular-nums', (ps.share ?? 0) >= PRACTICE_TARGET ? 'text-accent' : 'text-danger')}>
                {ps.share === null ? '—' : `${Math.round(ps.share * 100)}%`} <span className="text-base-500 font-normal">/ {Math.round(PRACTICE_TARGET * 100)}% target</span>
              </span>
            </div>
            <MiniBar value={Math.min(1, (ps.share ?? 0) / PRACTICE_TARGET)} color={(ps.share ?? 0) >= PRACTICE_TARGET ? '#7ce281' : '#ff6b6b'} />
            <p className="text-xs text-base-300 mt-3">
              Next up: <span className="font-semibold text-base-50">Ch {weakChapter.number}. {weakChapter.title}</span>
              {weakChapter.weakReason ? <span className="text-warn"> · {weakChapter.weakReason}</span> : ' · lowest readiness of what you\'ve learned'}
            </p>
            <p className="text-[11px] text-base-500 mt-1">30–45 minutes of exam-style questions on learned chapters, 2–3 times a week. Swap it in for some review time.</p>
            <Button size="sm" variant="secondary" className="mt-3" onClick={() => setPracticeOpen(true)}>
              <Plus size={14} /> Log practice
            </Button>
            <LogStudyDialog open={practiceOpen} onOpenChange={setPracticeOpen} minutes={null} presetKind="questions" presetChapter={weakChapter.number} />
          </CardContent>
        </Card>
      )}

      {readAheads.map((ra) => (
        <ReadAheadCard key={ra.exam.id} ra={ra} />
      ))}

      {tips.length > 0 && (
        <div>
          <SectionTitle
            right={
              <Link to="/stats" className="text-xs text-accent font-medium">
                All insights
              </Link>
            }
          >
            Insights
          </SectionTitle>
          <div className="space-y-2">
            {tips.map((t) => (
              <InsightRow key={t.title} insight={t} />
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-base-500 flex items-center gap-1.5 justify-center pt-2">
        <Clock size={12} /> Morning slot: {levelDef(level).weekday} min on work days · {levelDef(level).dayOff} min on days off
      </p>
    </div>
  );
}

function LearnRow({ id, done, onToggle }: { id: string; done: boolean; onToggle: () => void }) {
  const t = SUBTOPIC_BY_ID.get(id);
  if (!t) return null;
  const sec = SECTION_BY_ID.get(t.sectionId)!;
  const exam = examOf(t.exam);
  return (
    <div className={cn('flex items-center gap-2 rounded-xl border px-2.5 py-2', done ? 'border-accent/30 bg-accent-bg' : 'border-base-800 bg-base-850')}>
      <button
        onClick={onToggle}
        aria-label={done ? 'Mark not learned' : 'Mark learned'}
        className={cn('h-7 w-7 shrink-0 rounded-lg border-2 flex items-center justify-center', done ? 'bg-accent border-accent text-base-950' : 'border-base-600')}
      >
        {done && <Check size={16} strokeWidth={3} />}
      </button>
      <div className="flex-1 min-w-0">
        <p className={cn('text-sm font-medium truncate', done ? 'text-base-300 line-through' : 'text-base-50')}>
          <span className="text-base-400 tabular-nums mr-1.5">{t.code}</span>
          {t.title}
        </p>
        <p className="text-[11px] text-base-500 truncate">
          Ch {t.chapter} · {sec.title}
        </p>
      </div>
      <a href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg text-base-300 hover:bg-base-700" aria-label="Open on Study Hub">
        <ExternalLink size={16} />
      </a>
    </div>
  );
}
