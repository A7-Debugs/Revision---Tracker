import type { Confidence, Outcome, Rating, ReviewLog } from '@/lib/types';

/**
 * Review outcomes and how each maps onto the FSRS memory model.
 *
 * FSRS has four grades. Learners need five distinctions, so "Partial" (some key points missing) uses the FSRS
 * "Hard" memory update but is reviewed at half the Hard interval. The memory estimate stays valid — FSRS simply sees
 * an earlier review — while the order of next intervals is Incorrect < Partial < Difficult < Complete < Easy.
 * "Incorrect" is a lapse and asks you to re-learn the item before moving on.
 */
export interface OutcomeDef {
  id: Outcome;
  label: string;
  hint: string;
  grade: Rating;
  accuracy: number; // share of the content recalled, for mastery and analytics
  intervalFactor: number; // applied to the FSRS interval
  relearn: boolean; // re-study straight away and see it again this session
}

export const OUTCOMES: OutcomeDef[] = [
  { id: 'incorrect', label: 'Incorrect', hint: "Couldn't recall it or had to look", grade: 1, accuracy: 0, intervalFactor: 1, relearn: true },
  { id: 'partial', label: 'Partial', hint: 'Some key points missing', grade: 2, accuracy: 0.5, intervalFactor: 0.5, relearn: false },
  { id: 'difficult', label: 'Difficult', hint: 'All of it, with real effort', grade: 2, accuracy: 0.9, intervalFactor: 1, relearn: false },
  { id: 'complete', label: 'Complete', hint: 'All key points, normal effort', grade: 3, accuracy: 1, intervalFactor: 1, relearn: false },
  { id: 'easy', label: 'Easy', hint: 'Instant and complete', grade: 4, accuracy: 1, intervalFactor: 1, relearn: false },
];

export const OUTCOME = Object.fromEntries(OUTCOMES.map((o) => [o.id, o])) as Record<Outcome, OutcomeDef>;

/** Outcome of a review log, including logs recorded before outcomes existed (grade only). */
export function outcomeOf(log: Pick<ReviewLog, 'rating' | 'outcome'>): Outcome {
  if (log.outcome) return log.outcome;
  return ({ 1: 'incorrect', 2: 'difficult', 3: 'complete', 4: 'easy' } as const)[log.rating];
}

export function accuracyOf(log: Pick<ReviewLog, 'rating' | 'outcome' | 'accuracy'>): number {
  return log.accuracy ?? OUTCOME[outcomeOf(log)].accuracy;
}

/** A review counts as a failure for weak-flagging when key content was missing. */
export const isFailure = (o: Outcome) => o === 'incorrect' || o === 'partial';

/**
 * Confidence calibration from reviews that recorded confidence: how often "sure" was right vs "unsure".
 * Well calibrated = high accuracy when sure, and a clear gap to when unsure.
 */
export function calibration(logs: Pick<ReviewLog, 'rating' | 'outcome' | 'accuracy' | 'confidence'>[]) {
  const by = (c: Confidence) => logs.filter((l) => l.confidence === c);
  const acc = (xs: typeof logs) => (xs.length ? xs.reduce((a, l) => a + accuracyOf(l), 0) / xs.length : null);
  const sure = by('sure');
  const unsure = by('unsure');
  return { sureCount: sure.length, unsureCount: unsure.length, sureAccuracy: acc(sure), unsureAccuracy: acc(unsure) };
}
