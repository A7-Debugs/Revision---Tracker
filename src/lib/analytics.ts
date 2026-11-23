import { EXAMS, SUBTOPIC_BY_ID } from '@/data/syllabus';
import type { Card, SubtopicState } from './types';
import { addDays, daysBetween } from './id';
import { currentPhase, minutesByDate, pace, studyDays, recommendLevel, streak, targetMinutes, weekStart, evalWeek, overdueCount, dayHit, isDayOff } from './plan';
import { cardRetention, examDayRetention, isMastered, isReviewed } from './srs';
import { buildDayPlan, loadOutlook } from '@/engine/dayplan';
import { STATUS_TEXT } from '@/engine/planner';
import { accuracyOf, OUTCOMES, outcomeOf } from '@/engine/grading';
import type { AppData } from './useData';

export interface QueueItem {
  cardId: string;
  due: string;
  first: boolean;
  weak: boolean;
  retention: number | null;
}

/** Roughly how long one subtopic review takes, for planning. */
export const REVIEW_MINUTES = 2;

/** Everything due today in the focused exam. */
export function reviewQueue(d: AppData): QueueItem[] {
  return queueFor(d.cardMap, d.stateMap, d.today);
}

/**
 * Due queue: weak subtopics first, then lowest predicted recall, then first-time reviews. Within each group,
 * subtopics from the same section stay together so related ideas are reviewed side by side.
 */
export function queueFor(cardMap: Map<string, Card>, stateMap: Map<string, SubtopicState>, today: string): QueueItem[] {
  const out: QueueItem[] = [];
  for (const c of cardMap.values()) {
    if (c.due > today) continue;
    const first = !isReviewed(c);
    out.push({ cardId: c.id, due: c.due, first, weak: !!stateMap.get(c.id)?.weak, retention: first ? null : cardRetention(c, today) });
  }
  const group = (q: QueueItem) => (q.weak ? 0 : q.first ? 2 : 1);
  const order = (id: string) => SUBTOPIC_BY_ID.get(id)?.code ?? id;
  return out.sort((a, b) => group(a) - group(b) || (a.retention ?? 1) - (b.retention ?? 1) || order(a.cardId).localeCompare(order(b.cardId), undefined, { numeric: true }));
}

export function reviewsDoneToday(d: AppData): number {
  return d.reviews.filter((r) => r.date === d.today).length;
}

export interface ChapterStat {
  number: number;
  title: string;
  subtopics: number;
  learned: number;
  inReview: number; // subtopics reviewed at least once
  mastered: number;
  retention: number | null; // mean current recall of reviewed subtopics
  examRetention: number | null;
  lapses: number;
  lastReviewed: string | null;
  weak: number;
  quizAvg: number | null;
  lastQuiz: number | null;
  /** Share of the last 10 reviews in this chapter that were missed, partial or effortful (null under 4 reviews). */
  struggle: number | null;
  /** Set when the chapter needs attention, with the reason. */
  weakReason: string | null;
  /** 0..1 — coverage × memory, the per-chapter readiness. */
  readiness: number;
}

export function chapterStats(d: AppData): ChapterStat[] {
  return d.exam.chapters.map((ch) => {
    const subs = ch.sections.flatMap((s) => s.subtopics);
    const cards = subs.map((t) => d.cardMap.get(t.id)).filter((c): c is Card => !!c && isReviewed(c));
    const ret = cards.map((c) => cardRetention(c, d.today));
    const exRet = cards.map((c) => examDayRetention(c, d.plan.examDate));
    const logs = d.reviews.filter((r) => r.chapter === ch.number && r.retrievability !== null);
    const quizzes = d.mocks.filter((m) => m.chapter === ch.number && m.maxScore > 0);
    const learned = subs.filter((t) => d.stateMap.get(t.id)?.learnedAt).length;
    const weak = subs.filter((t) => d.stateMap.get(t.id)?.weak).length;
    const last10 = logs.slice(-10);
    const struggle = last10.length >= 4 ? last10.filter((r) => r.rating <= 2).length / last10.length : null;
    const lastQuiz = quizzes.length ? quizzes.at(-1)!.score / quizzes.at(-1)!.maxScore : null;
    const weakReason =
      lastQuiz !== null && lastQuiz < 0.6
        ? `latest quiz ${pct(lastQuiz)}`
        : struggle !== null && struggle >= 0.5
          ? `${pct(struggle)} of recent reviews missed or a struggle`
          : learned > 0 && weak / Math.max(1, learned) >= 0.3
            ? `${weak} weak subtopics`
            : null;
    return {
      number: ch.number,
      title: ch.title,
      subtopics: subs.length,
      learned,
      inReview: cards.length,
      mastered: cards.filter(isMastered).length,
      retention: ret.length ? mean(ret) : null,
      examRetention: exRet.length ? mean(exRet) : null,
      lapses: cards.reduce((a, c) => a + c.lapses, 0),
      lastReviewed: d.reviews.filter((r) => r.chapter === ch.number).at(-1)?.date ?? null,
      weak,
      quizAvg: quizzes.length ? mean(quizzes.map((q) => q.score / q.maxScore)) : null,
      lastQuiz,
      struggle,
      weakReason,
      readiness: ret.reduce((a, b) => a + b, 0) / Math.max(1, subs.length),
    };
  });
}

export interface Overview {
  coverage: number; // learned subtopics / all
  inReview: number;
  mastered: number;
  memory: number | null; // mean recall of reviewed subtopics
  readiness: number; // mean over ALL subtopics of current recall (unreviewed = 0)
  examFloor: number; // same, projected to exam day with no further reviews
  daysLeft: number;
  dueToday: number;
  overdue: number;
  streak: number;
  mockAvg: number | null; // last 3 full mocks / past papers
}

export function overview(d: AppData): Overview {
  const byDate = minutesByDate(d.sessions);
  const p = pace(d.settings, d.exam, d.states, d.today);
  const reviewed = d.cards.filter(isReviewed);
  const ret = reviewed.map((c) => cardRetention(c, d.today));
  const mocks = d.mocks.filter((m) => (m.kind === 'full-mock' || m.kind === 'past-paper') && m.maxScore > 0).slice(-3);
  const n = Math.max(1, d.exam.subtopics.length);
  return {
    coverage: p.learned / p.total,
    inReview: reviewed.length,
    mastered: reviewed.filter(isMastered).length,
    memory: ret.length ? mean(ret) : null,
    readiness: ret.reduce((a, b) => a + b, 0) / n,
    examFloor: reviewed.reduce((a, c) => a + examDayRetention(c, d.plan.examDate), 0) / n,
    daysLeft: daysBetween(d.today, d.plan.examDate),
    dueToday: reviewQueue(d).length,
    overdue: overdueCount(d.cards, d.today),
    streak: streak(d.settings, byDate, d.today),
    mockAvg: mocks.length ? mean(mocks.map((m) => m.score / m.maxScore)) : null,
  };
}

/** Practice = question practice + mocks: the activities that rehearse applying knowledge to exam scenarios. */
export const PRACTICE_TARGET = 0.2;

export function practiceShare(d: AppData, days = 7) {
  const from = addDays(d.today, -(days - 1));
  const recent = d.sessions.filter((s) => s.date >= from && s.date <= d.today);
  const total = recent.reduce((a, s) => a + s.minutes, 0);
  const practice = recent.filter((s) => s.kind === 'questions' || s.kind === 'mock');
  const practiceMin = practice.reduce((a, s) => a + s.minutes, 0);
  return { total, practiceMin, sessions: practice.length, share: total ? practiceMin / total : null };
}

/** Subtopics to re-study from recent quizzes: missed questions linked to a subtopic, last 30 days. */
export function restudyList(d: AppData) {
  const from = addDays(d.today, -30);
  const ids = new Map<string, string>();
  for (const m of d.mocks.filter((x) => x.date >= from))
    for (const q of m.missed ?? []) if (q.subtopicId && SUBTOPIC_BY_ID.has(q.subtopicId)) ids.set(q.subtopicId, m.date);
  return [...ids.keys()].filter((id) => d.stateMap.get(id)?.weak);
}

// ---------------------------------------------------------------------------------------------
// Series for charts
// ---------------------------------------------------------------------------------------------

export function weeklyMinutes(d: AppData, weeks = 10) {
  const byDate = minutesByDate(d.sessions);
  const ws = weekStart(d.today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(ws, -7 * (weeks - 1 - i));
    const w = evalWeek(d.settings, byDate, start, d.today);
    return { label: shortDate(start), hours: round1(w.minutes / 60), target: w.trackedDays ? round1(w.target / 60) : null };
  });
}

export interface HeatCell {
  date: string;
  minutes: number;
  level: 0 | 1 | 2 | 3; // none / below min / min / ideal
  future: boolean;
}

export function heatmap(d: AppData, weeks = 18): HeatCell[][] {
  const byDate = minutesByDate(d.sessions);
  const start = addDays(weekStart(d.today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => {
      const date = addDays(start, w * 7 + i);
      const minutes = byDate.get(date) ?? 0;
      const h = dayHit(minutes, targetMinutes(d.settings, date));
      return { date, minutes, future: date > d.today, level: (minutes === 0 ? 0 : h === 'miss' ? 1 : h === 'min' ? 2 : 3) as HeatCell['level'] };
    }),
  );
}

export function reviewForecast(d: AppData, days = 14) {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(d.today, i);
    const n = d.cards.filter((c) => (i === 0 ? c.due <= date : c.due === date)).length;
    return { label: i === 0 ? 'Today' : shortDate(date), date, reviews: n, minutes: n * REVIEW_MINUTES };
  });
}

export function learnedPerWeek(d: AppData, weeks = 10) {
  const ws = weekStart(d.today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(ws, -7 * (weeks - 1 - i));
    const end = addDays(start, 6);
    return { label: shortDate(start), subtopics: d.states.filter((s) => s.learnedAt && s.learnedAt >= start && s.learnedAt <= end).length };
  });
}

/** Weekly % of reviews rated Good/Easy (excluding first-time recalls). */
export function recallTrend(d: AppData, weeks = 10) {
  const ws = weekStart(d.today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(ws, -7 * (weeks - 1 - i));
    const end = addDays(start, 6);
    const rs = d.reviews.filter((r) => r.date >= start && r.date <= end && r.retrievability !== null);
    return { label: shortDate(start), recall: rs.length ? Math.round((rs.filter((r) => r.rating >= 3).length / rs.length) * 100) : null };
  });
}

export function mockSeries(d: AppData) {
  return d.mocks
    .filter((m) => m.maxScore > 0)
    .map((m) => ({ label: shortDate(m.date), score: Math.round((m.score / m.maxScore) * 100), kind: m.kind }));
}

/** How reviews turned out (excluding first reviews), by outcome. */
export function outcomeMix(d: AppData) {
  const rs = d.reviews.filter((r) => r.retrievability !== null);
  const n = rs.length || 1;
  return OUTCOMES.map((o) => {
    const count = rs.filter((r) => outcomeOf(r) === o.id).length;
    return { outcome: o.id, label: o.label, count, share: count / n };
  });
}

// ---------------------------------------------------------------------------------------------
// Insights — plain-language observations, most important first.
// ---------------------------------------------------------------------------------------------

export interface Insight {
  tone: 'good' | 'warn' | 'bad' | 'info';
  title: string;
  body: string;
}

export function insights(d: AppData): Insight[] {
  const out: (Insight & { w: number })[] = [];
  const s = d.settings;
  const byDate = minutesByDate(d.sessions);
  const p = pace(s, d.exam, d.states, d.today);
  const phase = currentPhase(d.plan, d.exam.id, d.today);
  const ov = overview(d);
  const stats = chapterStats(d);
  const daysTracked = daysBetween(s.startedAt, d.today) + 1;

  // Schedule status from the backward planner (pace vs. learn-by, capacity, preparation time).
  const plan = buildDayPlan(d);
  const sched = plan.schedule;
  if (phase.newContent && p.remaining > 0) {
    const tone: Insight['tone'] = sched.status === 'at-risk' ? 'bad' : sched.status.includes('behind') ? 'warn' : 'good';
    out.push({
      w: sched.status === 'at-risk' ? 100 : sched.status === 'significantly-behind' ? 92 : sched.status === 'slightly-behind' ? 70 : 30,
      tone,
      title: STATUS_TEXT[sched.status],
      body: `${sched.headline}${sched.options[0] ? ` Best option: ${sched.options[0].title.toLowerCase()}.` : ''}`,
    });
  }

  // Evidence: how much is still recalled about a week after the last review.
  const weekOld = d.reviews.filter((r) => r.retrievability !== null && r.elapsedDays >= 5 && r.elapsedDays <= 10);
  if (weekOld.length >= 8) {
    const kept = weekOld.filter((r) => accuracyOf(r) >= 0.9).length / weekOld.length;
    out.push({
      w: kept < 0.7 ? 66 : 28,
      tone: kept >= 0.85 ? 'good' : kept >= 0.7 ? 'info' : 'warn',
      title: `You retain ${pct(kept)} of material after about a week`,
      body:
        kept >= 0.85
          ? `Based on ${weekOld.length} reviews 5–10 days after the previous one. Spacing is working; intervals will keep lengthening.`
          : `Based on ${weekOld.length} reviews 5–10 days after the previous one. Healthy is ~85–90%. Spend more of each learning session on recall (close the book and explain) before moving on.`,
    });
  }

  // Learning faster than consolidating: lots of new material, but its first reviews are failing.
  const recentNew = new Set(d.states.filter((x) => x.learnedAt && x.learnedAt >= addDays(d.today, -14)).map((x) => x.id));
  const firstTries = d.reviews.filter((r) => recentNew.has(r.cardId) && r.retrievability === null);
  if (recentNew.size >= 8 && firstTries.length >= 6) {
    const failed = firstTries.filter((r) => accuracyOf(r) < 0.9).length / firstTries.length;
    if (failed >= 0.4)
      out.push({
        w: 74,
        tone: 'warn',
        title: 'New learning is outpacing consolidation',
        body: `${pct(failed)} of first reviews of material learned in the last two weeks were missed or partial. Learn fewer subtopics per session and end each one with a 5-minute recall from memory.`,
      });
  }

  // Review workload vs. the time set aside for it over the next two weeks.
  const outlook = loadOutlook(d, plan, 14);
  const dueSum = outlook.reduce((a, x) => a + x.due, 0);
  const capSum = outlook.reduce((a, x) => a + x.capacity, 0);
  if (capSum > 0 && dueSum > capSum * 1.2 && !plan.inRecovery)
    out.push({
      w: 64,
      tone: 'warn',
      title: 'Reviews are growing faster than your study time',
      body: `${dueSum} reviews fall due in the next 14 days against room for about ${capSum}. The plan will spread them by priority, but adding a little study time, or slowing new learning slightly, keeps the backlog from building.`,
    });

  // Later exams: warn early if their learning window is too short for their syllabus.
  for (const later of EXAMS.filter((e) => e.ready && s.exams[e.id].examDate > d.plan.examDate)) {
    const lp = s.exams[later.id];
    const lpace = pace(s, later, d.allStates, d.today);
    const days = studyDays(s, lp.startFrom > d.today ? lp.startFrom : d.today, lp.learnBy);
    const perDay = days > 0 ? lpace.remaining / days : lpace.remaining;
    if (lpace.remaining > 0 && perDay > 5)
      out.push({
        w: phase.id === 'learn' ? 40 : 68,
        tone: 'warn',
        title: `${later.name} window is tight`,
        body: `${lpace.remaining} ${later.code} subtopics between ${fmt(lp.startFrom)} and ${fmt(lp.learnBy)} is ~${round1(perDay)} per study day. Reading ahead one ${later.code} chapter a week now (e.g. on a day off) would bring that down. Adjust dates in Me → Settings.`,
      });
  }

  // Review backlog: handled by recovery mode, so this explains rather than demands.
  if (plan.inRecovery && plan.workload.recovery)
    out.push(
      plan.workload.recovery.clearsOn
        ? {
            w: 60,
            tone: 'info',
            title: `Recovery: ${plan.workload.backlog} reviews spread over ${plan.workload.recovery.days} study days`,
            body: `${plan.workload.highPriority} are high priority and come first. New learning continues at a reduced pace until ${fmt(plan.workload.recovery.clearsOn)}.`,
          }
        : {
            w: 90,
            tone: 'bad',
            title: 'Reviews exceed the time you have',
            body: "The reviews falling due are more than your available time can absorb, so this backlog won't clear by itself. Add study time in Settings or slow new learning for a week.",
          },
    );

  // Weakest chapter (by recall, among reviewed)
  const reviewed = stats.filter((c) => c.retention !== null && c.inReview >= 1);
  if (reviewed.length >= 2) {
    const worst = [...reviewed].sort((a, b) => a.retention! - b.retention!)[0];
    if (worst.retention! < 0.85)
      out.push({
        w: 70,
        tone: 'warn',
        title: `Weakest chapter: ${worst.number}. ${worst.title}`,
        body: `Predicted recall ${pct(worst.retention)}${worst.lapses ? ` with ${worst.lapses} lapse${worst.lapses > 1 ? 's' : ''}` : ''}. Re-read the visual overview and redo the chapter quiz on the Study Hub.`,
      });
  }

  // Leech subtopics (forgotten repeatedly)
  const leeches = d.cards.filter((c) => c.lapses >= 3);
  if (leeches.length)
    out.push({
      w: 75,
      tone: 'warn',
      title: `${leeches.length} subtopic${leeches.length > 1 ? 's keep' : ' keeps'} slipping`,
      body: `${leeches.slice(0, 3).map((c) => `${SUBTOPIC_BY_ID.get(c.id)?.code} ${SUBTOPIC_BY_ID.get(c.id)?.title}`).join(', ')} — forgotten 3+ times. Re-reading won't fix this; make your own summary or mnemonic, then test yourself with a question.`,
    });

  // Weak chapters (auto-flagged)
  const weakChs = stats.filter((c) => c.weakReason);
  if (weakChs.length)
    out.push({
      w: 78,
      tone: 'warn',
      title: `Weak: ${weakChs.map((c) => `Ch ${c.number}`).join(', ')}`,
      body: `${weakChs.map((c) => `Ch ${c.number} (${c.weakReason})`).join('; ')}. Re-learn the flagged subtopics from the Study Hub, do a Review → Weak areas session, then retake the chapter quiz.`,
    });

  // Rating calibration: lots of "difficult" and no misses usually means misses are being softened.
  const graded = d.reviews.filter((r) => r.retrievability !== null && r.date >= addDays(d.today, -21));
  if (graded.length >= 10) {
    const outcomes = graded.map((r) => outcomeOf(r));
    const difficult = outcomes.filter((o) => o === 'difficult').length / graded.length;
    const misses = outcomes.filter((o) => o === 'incorrect' || o === 'partial').length;
    if (difficult >= 0.5 && misses === 0)
      out.push({
        w: 72,
        tone: 'warn',
        title: `${pct(difficult)} of reviews rated Difficult, none missed`,
        body: "If any key point was missing it's Partial; if you had to look it's Incorrect. Rating those as Difficult tells the scheduler you know it, so it waits too long and the gap grows.",
      });
  }

  // Question practice share
  const ps = practiceShare(d);
  if (daysTracked >= 7 && ps.total >= 120 && (ps.share ?? 0) < PRACTICE_TARGET)
    out.push({
      w: 88,
      tone: 'bad',
      title: `Question practice: ${pct(ps.share ?? 0)} of this week's time`,
      body: `${ps.practiceMin} of ${ps.total} minutes. The exam rewards applying knowledge to scenarios, and that's a separate skill from knowing the content. Aim for 2–3 sessions of 30–45 minutes a week (about ${Math.round(PRACTICE_TARGET * 100)}%+ of your time), on chapters you've already learned, weakest first.`,
    });

  // Weekly time trend
  const wk = weeklyMinutes(d, 4);
  const full = wk.slice(0, 3).map((w) => w.hours);
  if (daysTracked >= 21 && full[2] < full[1] && full[1] < full[0])
    out.push({
      w: 58,
      tone: 'warn',
      title: 'Weekly study time is falling',
      body: `${full.map((h) => `${h}h`).join(' → ')} over the last three weeks. On shift days, mark Today as a short day and do a 20-minute review. It keeps the streak and your memory going without a full session.`,
    });

  // Neglected learned chapters
  const neglected = stats.filter((c) => c.inReview > 0 && c.lastReviewed && daysBetween(c.lastReviewed, d.today) >= 21);
  if (neglected.length)
    out.push({
      w: 45,
      tone: 'info',
      title: 'Chapters not touched in 3+ weeks',
      body: `${neglected.map((c) => `Ch ${c.number}`).join(', ')}. The scheduler says they're still fine, but a quick Study Hub quiz confirms it.`,
    });

  // Consistency & level
  if (daysTracked >= 7) {
    const rec = recommendLevel(s, byDate, ov.overdue, d.today);
    if (rec.status === 'level-up') out.push({ w: 80, tone: 'good', title: rec.headline, body: `${rec.detail} Apply it from the Me tab.` });
    if (rec.status === 'ease-off') out.push({ w: 80, tone: 'warn', title: rec.headline, body: rec.detail });
    const last7 = Array.from({ length: 7 }, (_, i) => addDays(d.today, -1 - i)).filter((x) => x >= s.startedAt);
    const offDays = last7.filter((x) => isDayOff(s, x));
    const offMins = offDays.reduce((a, x) => a + (byDate.get(x) ?? 0), 0);
    const offTarget = offDays.reduce((a, x) => a + targetMinutes(s, x), 0);
    if (offDays.length && offTarget && offMins / offTarget < 0.5)
      out.push({
        w: 55,
        tone: 'warn',
        title: 'Days off are under-used',
        body: `You studied ${Math.round(offMins)} of ${offTarget} target minutes on days off this past week. Days off are where you get ahead — block a morning slot before plans fill it.`,
      });
  }
  if (ov.streak >= 7) out.push({ w: 25, tone: 'good', title: `${ov.streak}-day streak`, body: 'Consistency matters more than intensity for long-term memory. Keep the chain alive, even with a minimum day.' });

  // Recall quality
  const recent = d.reviews.filter((r) => r.retrievability !== null && r.date >= addDays(d.today, -14));
  if (recent.length >= 10) {
    const good = recent.filter((r) => r.rating >= 3).length / recent.length;
    if (good < 0.75)
      out.push({
        w: 60,
        tone: 'warn',
        title: `Recall success ${pct(good)} over 2 weeks`,
        body: 'Below the ~85–90% a healthy schedule produces. You may be rating too generously at first recall, or learning faster than you can retain — slow new content slightly.',
      });
    else if (good > 0.97)
      out.push({ w: 20, tone: 'info', title: 'Recall is near-perfect', body: 'If reviews feel too easy, lower the target retention in Settings to space them further apart and save time.' });
  }

  // Mocks
  const mocks = d.mocks.filter((m) => (m.kind === 'full-mock' || m.kind === 'past-paper') && m.maxScore > 0);
  const left = daysBetween(d.today, d.plan.examDate);
  if (left <= 42 && mocks.length === 0)
    out.push({ w: 85, tone: 'bad', title: 'No full mock yet', body: `${left} days to go. Sit a timed 3-hour mock this week — exam technique and time management are worth as many marks as knowledge.` });
  if (ov.mockAvg !== null)
    out.push(
      ov.mockAvg >= 0.6
        ? { w: 35, tone: 'good', title: `Mock average ${pct(ov.mockAvg)}`, body: 'Comfortably above the 50% pass mark. Keep sitting them under timed conditions.' }
        : { w: 85, tone: ov.mockAvg >= 0.5 ? 'warn' : 'bad', title: `Mock average ${pct(ov.mockAvg)}`, body: 'Too close to (or under) the 50% pass mark. Review every lost mark: knowledge gap → add to weak list; technique gap → practise Section B answer planning.' },
    );

  // Phase nudge
  if (phase.id === 'revise' || phase.id === 'final')
    out.push({ w: 65, tone: 'info', title: `${phase.name} phase — Level ${phase.floor}+`, body: `${phase.focus} This is the stretch where revision takes priority over the gym.` });

  if (out.length === 0)
    out.push({ w: 0, tone: 'info', title: 'Insights build as you log', body: 'Learn a few subtopics, do your first reviews and log study time. Patterns appear after about a week.' });

  return out.sort((a, b) => b.w - a.w).map(({ w: _w, ...i }) => i);
}

// ---------------------------------------------------------------------------------------------

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const round1 = (x: number) => Math.round(x * 10) / 10;
export const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
/** Date with the year, for projections that can land in a different year. */
export function fmtYear(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmt(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
