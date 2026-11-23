import type { Card } from '@/lib/types';
import { currentPhase, targetMinutes, type Phase } from '@/lib/plan';
import type { AppData } from '@/lib/useData';
import { addDays } from '@/lib/id';
import { planReviews, type ReviewWorkload } from './workload';
import { schedulePlan, type ExamSchedule } from './planner';

/**
 * One day's plan: reviews, new learning and practice all come out of the same time budget, so the plan always
 * fits the day. Shares of the day by phase (reviews / practice; learning gets the rest):
 *   learning phase   35% / 15%   (recovery: 55% / 15% — more reviewing, but learning never stops)
 *   exam practice    40% / 60%
 *   final revision   40% / 60%
 */
export type SessionType = 'learning' | 'review' | 'mixed' | 'practice' | 'consolidation' | 'rest';

export const SESSION_LABEL: Record<SessionType, string> = {
  learning: 'Learning session',
  review: 'Review session',
  mixed: 'Mixed session',
  practice: 'Exam practice',
  consolidation: 'Consolidation',
  rest: 'Rest day',
};

export interface DayPlan {
  minutes: number;
  phase: Phase;
  reviews: { count: number; minutes: number };
  learning: { count: number; minutes: number };
  practice: { minutes: number };
  workload: ReviewWorkload;
  schedule: ExamSchedule;
  session: SessionType;
  sessionWhy: string;
  inRecovery: boolean;
}

function shares(phase: Phase, recovery: boolean) {
  if (phase.id === 'final' || phase.id === 'exam') return { review: 0.4, practice: 0.6 };
  if (phase.id === 'revise') return { review: 0.4, practice: 0.6 };
  if (phase.id === 'learn') return { review: recovery ? 0.55 : 0.35, practice: 0.15 };
  return { review: 0.5, practice: 0 }; // not started / done: just keep anything learned alive
}

export function buildDayPlan(d: AppData): DayPlan {
  const s = d.settings;
  const today = d.today;
  const schedule = schedulePlan({ settings: s, exam: d.exam, states: d.states, sessions: d.sessions, reviews: d.reviews, today });
  const mpr = schedule.calibration.minutesPerReview;
  const mps = schedule.calibration.minutesPerSubtopic;
  const weakIds = new Set(d.states.filter((x) => x.weak).map((x) => x.id));
  const order = new Map(d.exam.subtopics.map((t, i) => [t.id, i / Math.max(1, d.exam.subtopics.length - 1)]));
  const weights = d.plan.weights ?? {};
  const context = (c: Card) => ({ position: order.get(c.id) ?? 1, weight: weights[c.chapter] });
  const phaseOn = (date: string) => currentPhase(d.plan, d.exam.id, date);
  const slots = (date: string, recovery: boolean) => {
    const m = targetMinutes(s, date);
    if (m <= 0) return 0;
    return Math.max(3, Math.floor((m * shares(phaseOn(date), recovery).review) / mpr));
  };

  // First pass at normal capacity; if that can't absorb what's due, plan the recovery with the larger review share.
  const base = planReviews({ cards: d.cards, today, weakIds, context, capacity: (x) => slots(x, false), minutesPerReview: mpr });
  const inRecovery = base.recovery !== null;
  const workload = inRecovery ? planReviews({ cards: d.cards, today, weakIds, context, capacity: (x) => slots(x, true), minutesPerReview: mpr }) : base;

  const minutes = targetMinutes(s, today);
  const phase = phaseOn(today);
  const sh = shares(phase, inRecovery);
  const reviewMin = Math.min(workload.estMinutesToday, Math.round(minutes * sh.review));
  const practiceMin = Math.round(minutes * sh.practice);
  const learnBudget = Math.max(0, minutes - reviewMin - practiceMin);
  const quota = Math.min(schedule.pace.quotaToday, Math.floor(learnBudget / mps));
  const count = Math.max(0, quota);
  // Time not needed for learning goes to practice rather than vanishing.
  const learnMin = Math.round(count * mps);
  const practice = practiceMin + Math.max(0, learnBudget - learnMin);

  let session: SessionType;
  let sessionWhy: string;
  if (minutes === 0) {
    session = 'rest';
    sessionWhy = 'No study time planned today.';
  } else if (phase.id === 'final' || phase.id === 'exam') {
    session = 'practice';
    sessionWhy = 'Final revision: timed questions and mocks build exam technique; reviews keep everything warm.';
  } else if (phase.id === 'revise') {
    session = 'practice';
    sessionWhy = 'Learning phase is over: exam-style and mixed-topic questions now earn the most marks.';
  } else if (inRecovery) {
    session = 'mixed';
    sessionWhy = `Recovery: the most at-risk reviews first, then ${count ? `${count} new subtopic${count > 1 ? 's' : ''} so the syllabus keeps moving` : 'practice'}.`;
  } else if (workload.today.length && count) {
    session = 'mixed';
    sessionWhy = 'Warm up with due reviews, then new material while your mind is primed.';
  } else if (count) {
    session = 'learning';
    sessionWhy = 'Nothing due: a full learning session.';
  } else if (workload.today.length) {
    session = 'review';
    sessionWhy = 'Reviews only today.';
  } else {
    session = 'consolidation';
    sessionWhy = 'Nothing due and no new material scheduled: connect and explain what you have learned, or practise questions.';
  }

  return {
    minutes,
    phase,
    reviews: { count: workload.today.length, minutes: reviewMin },
    learning: { count, minutes: learnMin },
    practice: { minutes: practice },
    workload,
    schedule,
    session,
    sessionWhy,
    inRecovery,
  };
}

/** Daily review load vs capacity for the next `days` days — shows when reviews outgrow the time available. */
export function loadOutlook(d: AppData, plan: DayPlan, days = 14) {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(d.today, i);
    const due = d.cards.filter((c) => (i === 0 ? c.due <= date : c.due === date)).length;
    const minutes = targetMinutes(d.settings, date);
    return { date, due, capacity: Math.floor((minutes * 0.35) / plan.schedule.calibration.minutesPerReview) };
  });
}
