import type { ReviewLog, Settings, StudySession, SubtopicState } from '@/lib/types';
import { addDays, daysBetween } from '@/lib/id';
import { DEFAULT_MINUTES_PER_SUBTOPIC, LEARN_SHARE, learningMinutes, pace, studyDays, targetMinutes, type Pace } from '@/lib/plan';
import { SUBTOPIC_BY_ID, type Exam } from '@/data/syllabus';

/**
 * Backward exam planning.
 *
 * Working back from the exam date, the programme reserves (as shares of the whole programme, with floors and caps):
 *   final revision     12%  (7–21 days)   timed mocks, weakest topics, light reviews
 *   exam practice      20%  (14–42 days)  mixed-topic tests, exam-style and timed questions
 *   contingency         7%  (3–10 days)   illness, work, life — unplanned on purpose
 *   learning           the rest           new material + consolidation + spaced reviews + topic quizzes
 * so the learning phase can never consume the whole study period.
 */

export const DEFAULT_MINUTES_PER_REVIEW = 2.5;

export interface Calibration {
  minutesPerSubtopic: number;
  minutesPerReview: number;
  /** Whether each figure comes from your own logs or is a default. */
  fromLogs: { learning: boolean; review: boolean };
}

/** Minutes per subtopic and per review, measured from your own study log when there's enough of it. */
export function calibrate(examId: string, sessions: StudySession[], states: SubtopicState[], reviews: ReviewLog[]): Calibration {
  const learnMin = sessions.filter((s) => s.exam === examId && s.kind === 'learn').reduce((a, s) => a + s.minutes, 0);
  const learned = states.filter((s) => s.learnedAt && s.id.startsWith(`${examId}:`)).length;
  const learnOk = learned >= 8 && learnMin > 0;

  // Only days with per-subtopic reviews (older logs reviewed whole sections) and a logged review session.
  const perDay = new Map<string, number>();
  for (const r of reviews) if (r.exam === examId && SUBTOPIC_BY_ID.has(r.cardId)) perDay.set(r.date, (perDay.get(r.date) ?? 0) + 1);
  let revMin = 0;
  let revCount = 0;
  for (const s of sessions)
    if (s.exam === examId && s.kind === 'review' && perDay.has(s.date)) {
      revMin += s.minutes;
      revCount += perDay.get(s.date)!;
      perDay.delete(s.date); // count a day's reviews once
    }
  const revOk = revCount >= 15;
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
  return {
    minutesPerSubtopic: learnOk ? clamp(learnMin / learned, 8, 40) : DEFAULT_MINUTES_PER_SUBTOPIC,
    minutesPerReview: revOk ? clamp(revMin / revCount, 1, 6) : DEFAULT_MINUTES_PER_REVIEW,
    fromLogs: { learning: learnOk, review: revOk },
  };
}

export type PhaseKind = 'learning' | 'contingency' | 'practice' | 'final';

export interface PlanPhase {
  kind: PhaseKind;
  label: string;
  from: string;
  to: string;
  days: number;
  minutes: number;
  focus: string;
}

export type ScheduleStatus = 'not-started' | 'complete' | 'ahead' | 'on-track' | 'slightly-behind' | 'significantly-behind' | 'at-risk';

export const STATUS_TEXT: Record<ScheduleStatus, string> = {
  'not-started': 'Not started',
  complete: 'Syllabus covered',
  ahead: 'Ahead of schedule',
  'on-track': 'On schedule',
  'slightly-behind': 'Slightly behind',
  'significantly-behind': 'Significantly behind',
  'at-risk': 'At risk',
};

export interface ReplanOption {
  title: string;
  detail: string;
}

export interface ExamSchedule {
  status: ScheduleStatus;
  headline: string;
  phases: PlanPhase[];
  recommendedLearnBy: string;
  learnBy: string;
  /** Practice + revision days left after your learn-by date, and how many the plan recommends. */
  prepDays: number;
  recommendedPrepDays: number;
  requiredMinutes: number;
  availableMinutes: number;
  /** availableMinutes / requiredMinutes for the remaining learning. */
  feasibility: number;
  finishAtPace: string | null;
  finishAtCapacity: string | null;
  /** Days between projected finish and learn-by (positive = late). */
  daysLate: number | null;
  options: ReplanOption[];
  pace: Pace;
  calibration: Calibration;
}

const CONTINGENCY = 0.1; // share of learning capacity held back for interruptions

function share(n: number, pct: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, Math.round(n * pct)));
}

/** Learning-phase minutes between two dates (inclusive), net of contingency. */
function learningCapacity(s: Settings, from: string, to: string): number {
  let m = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) m += learningMinutes(s, d);
  return m * (1 - CONTINGENCY);
}

/** Date on which `remaining` subtopics would be learned using all available learning time from `from`. */
function finishWithCapacity(s: Settings, from: string, remaining: number, mps: number): string | null {
  let left = remaining * mps;
  if (left <= 0) return from;
  for (let i = 0; i < 730; i++) {
    const d = addDays(from, i);
    left -= learningMinutes(s, d) * (1 - CONTINGENCY);
    if (left <= 0) return d;
  }
  return null;
}

const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export interface PlanInput {
  settings: Settings;
  exam: Exam;
  states: SubtopicState[];
  sessions: StudySession[];
  reviews: ReviewLog[];
  today: string;
}

export function schedulePlan({ settings: s, exam, states, sessions, reviews, today }: PlanInput): ExamSchedule {
  const plan = s.exams[exam.id];
  const cal = calibrate(exam.id, sessions, states, reviews);
  const p = pace(s, exam, states, today, cal.minutesPerSubtopic);
  const start = plan.startFrom;
  const total = Math.max(1, daysBetween(start, plan.examDate));
  const finalDays = share(total, 0.12, 7, 21);
  const practiceDays = share(total, 0.2, 14, 42);
  const contingencyDays = share(total, 0.07, 3, 10);
  const recommendedPrepDays = finalDays + practiceDays + contingencyDays;
  const recommendedLearnBy = addDays(plan.examDate, -recommendedPrepDays - 1);
  const learnBy = plan.learnBy;
  const prepDays = Math.max(0, daysBetween(learnBy, plan.examDate) - 1);

  // Phase timeline from your learn-by date (or the recommended one if yours is later than it).
  const learnEnd = learnBy < recommendedLearnBy ? learnBy : recommendedLearnBy;
  const finalFrom = addDays(plan.examDate, -finalDays);
  const practiceFrom = addDays(finalFrom, -practiceDays);
  const minutes = (a: string, b: string) => {
    let m = 0;
    for (let d = a; d <= b; d = addDays(d, 1)) m += targetMinutes(s, d);
    return m;
  };
  const phaseFrom = today > start ? today : start;
  const raw: Omit<PlanPhase, 'days' | 'minutes'>[] = [
    { kind: 'learning', label: 'Learning & consolidation', from: start, to: learnEnd, focus: 'New material, spaced reviews, end-of-chapter quizzes' },
    { kind: 'contingency', label: 'Contingency', from: addDays(learnEnd, 1), to: addDays(practiceFrom, -1), focus: 'Held free for interruptions; otherwise early practice' },
    { kind: 'practice', label: 'Exam practice', from: practiceFrom, to: addDays(finalFrom, -1), focus: 'Mixed-topic tests, exam-style and timed questions' },
    { kind: 'final', label: 'Final revision', from: finalFrom, to: addDays(plan.examDate, -1), focus: 'Timed mocks, weakest topics, light reviews' },
  ];
  const phases = raw
    .filter((ph) => ph.to >= ph.from)
    .map((ph) => {
      const from = ph.from < phaseFrom && ph.to >= phaseFrom ? phaseFrom : ph.from;
      return { ...ph, days: daysBetween(ph.from, ph.to) + 1, minutes: ph.to >= phaseFrom ? minutes(from, ph.to) : 0 };
    });

  const requiredMinutes = p.remaining * cal.minutesPerSubtopic;
  const availableMinutes = Math.round(learningCapacity(s, phaseFrom, learnBy));
  const feasibility = requiredMinutes > 0 ? availableMinutes / requiredMinutes : 1;
  const finishAtCapacity = finishWithCapacity(s, phaseFrom, p.remaining, cal.minutesPerSubtopic);
  const paceReliable = daysBetween(start > s.startedAt ? start : s.startedAt, today) >= 6;
  const finishAtPace = paceReliable ? p.projectedFinish : null;
  const ref = finishAtPace ?? finishAtCapacity;
  const daysLate = ref ? daysBetween(learnBy, ref) : null;

  let status: ScheduleStatus;
  if (p.remaining === 0) status = 'complete';
  else if (today < start) status = 'not-started';
  else if (ref === null || feasibility < 0.75 || ref > addDays(plan.examDate, -10)) status = 'at-risk';
  else if (daysLate! <= -5) status = 'ahead';
  else if (daysLate! <= 0) status = 'on-track';
  else if (daysLate! <= 10 && ref <= addDays(plan.examDate, -21)) status = 'slightly-behind';
  else status = 'significantly-behind';

  const headline =
    status === 'complete'
      ? 'All new material covered. Practice and review from here.'
      : status === 'not-started'
        ? `Starts ${nice(start)}.`
        : ref
          ? ref >= plan.examDate
            ? `${finishAtPace ? `At your recent pace (${Math.round(p.recentRate * 14)} subtopic${Math.round(p.recentRate * 14) === 1 ? '' : 's'} in the last 14 study days)` : 'Using your available time'} the syllabus would not be finished before the exam.`
            : `${finishAtPace ? 'At your recent pace' : 'Using your available time'} you'll finish learning on ${nice(ref)}${daysLate! > 0 ? `, ${daysLate} days after your ${nice(learnBy)} target` : daysLate! < 0 ? `, ${-daysLate!} days early` : ', on target'}.`
          : 'No recent learning to project from yet.';

  // Re-planning options — instead of quietly increasing the daily load.
  const options: ReplanOption[] = [];
  if (status !== 'complete' && status !== 'not-started') {
    const shortfall = requiredMinutes - availableMinutes;
    const days = studyDays(s, phaseFrom, learnBy);
    if (shortfall > 0 && days > 0) {
      const extra = Math.ceil(shortfall / (1 - CONTINGENCY) / LEARN_SHARE / days / 5) * 5;
      options.push({ title: `Add ~${extra} min a day`, detail: `Finishes learning by ${nice(learnBy)} with your current plan for practice and revision intact.` });
    }
    if (finishAtPace && finishAtCapacity && finishAtPace > finishAtCapacity)
      options.push({
        title: 'Use the time you said you have',
        detail: `Your recent pace uses less than your available time. Using it fully finishes learning on ${nice(finishAtCapacity)}.`,
      });
    // Only offer a later learn-by date if it still leaves at least two weeks for practice before the exam.
    if (finishAtCapacity && finishAtCapacity > learnBy && finishAtCapacity <= addDays(plan.examDate, -15)) {
      const left = Math.max(0, daysBetween(finishAtCapacity, plan.examDate) - 1);
      options.push({
        title: `Move learn-by to ${nice(finishAtCapacity)}`,
        detail: `Leaves ${left} days for practice and revision (recommended ${recommendedPrepDays}).${left < recommendedPrepDays ? ' Exam practice would be squeezed.' : ''}`,
      });
    }
    if (status === 'at-risk' || (finishAtCapacity ?? '9999') > addDays(plan.examDate, -15))
      options.push({ title: 'Consider the next exam sitting', detail: 'At the time you have, the syllabus and enough exam practice will not both fit before this exam date.' });
    if (plan.weights && Object.keys(plan.weights).length)
      options.push({ title: 'Prioritise high-weight chapters', detail: 'Learn the chapters with the most exam weighting first; low-weight ones get lighter coverage.' });
  }

  return {
    status,
    headline,
    phases,
    recommendedLearnBy,
    learnBy,
    prepDays,
    recommendedPrepDays,
    requiredMinutes: Math.round(requiredMinutes),
    availableMinutes,
    feasibility,
    finishAtPace,
    finishAtCapacity,
    daysLate,
    options,
    pace: p,
    calibration: cal,
  };
}
