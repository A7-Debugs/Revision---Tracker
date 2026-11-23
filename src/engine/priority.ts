import type { Card } from '@/lib/types';
import { cardRetention, isReviewed } from '@/lib/srs';
import { daysBetween } from '@/lib/id';
import { isFailure } from './grading';

/**
 * How urgent a due review is, 0..1, with the reasons behind it.
 *
 * Weights (sum to 1):
 *   forgetting risk  0.40  1 − predicted recall now: the review protects the most memory where recall has dropped most
 *   overdue          0.10  days overdue relative to the interval that was planned
 *   weakness         0.20  flagged weak, last attempt failed, or forgotten before (lapses)
 *   first review     0.15  never reviewed since learning: the first retrieval does the most for consolidation
 *   foundation       0.05  earlier in the syllabus = more later material builds on it
 *   exam weighting   0.10  chapter weight in the exam, if known (average when unknown)
 */
export const PRIORITY_WEIGHTS = { risk: 0.4, overdue: 0.1, weakness: 0.2, first: 0.15, foundation: 0.05, weight: 0.1 };

export interface PriorityContext {
  today: string;
  weak: boolean;
  /** Position in the syllabus, 0 (first) .. 1 (last). */
  position: number;
  /** Exam weighting of the chapter, 0..1; undefined = unknown. */
  weight?: number;
}

export interface Priority {
  score: number;
  /** Predicted recall now; null for a never-reviewed card. */
  recall: number | null;
  overdueDays: number;
  reasons: string[];
}

export function reviewPriority(card: Card, ctx: PriorityContext): Priority {
  const W = PRIORITY_WEIGHTS;
  const reviewed = isReviewed(card);
  const recall = reviewed ? cardRetention(card, ctx.today) : null;
  const overdueDays = Math.max(0, daysBetween(card.due, ctx.today));
  const planned = Math.max(1, daysBetween(card.lastReview, card.due));
  const reasons: string[] = [];

  // A never-reviewed card is assumed fairly fragile: risk grows with days since learning.
  const risk = recall !== null ? 1 - recall : Math.min(1, 0.3 + 0.1 * daysBetween(card.lastReview, ctx.today));
  const overdue = Math.min(1, overdueDays / planned);
  const failedLast = card.lastOutcome ? isFailure(card.lastOutcome) : false;
  const weakness = ctx.weak || failedLast ? 1 : Math.min(1, card.lapses * 0.4);
  const first = reviewed ? 0 : 1;
  const foundation = 1 - Math.max(0, Math.min(1, ctx.position));
  const weight = ctx.weight ?? 0.5;

  if (recall !== null && recall < 0.7) reasons.push(`recall down to ${Math.round(recall * 100)}%`);
  if (overdueDays > 0) reasons.push(`${overdueDays}d overdue`);
  if (ctx.weak) reasons.push('weak');
  else if (failedLast) reasons.push('missed last time');
  else if (card.lapses) reasons.push(`forgotten ${card.lapses}×`);
  if (first) reasons.push('first review');
  if (ctx.weight !== undefined && ctx.weight >= 0.7) reasons.push('high exam weighting');

  const score = W.risk * risk + W.overdue * overdue + W.weakness * weakness + W.first * first + W.foundation * foundation + W.weight * weight;
  return { score, recall, overdueDays, reasons };
}

/** "High priority" = memory at real risk or known weak: these come first in recovery. */
export const isHighPriority = (p: Priority, weak: boolean) => weak || (p.recall !== null && p.recall < 0.7) || (p.recall === null && p.overdueDays >= 2);

/** Still above 85% recall and not weak: can wait a few days at little cost. */
export const isSafeToDefer = (p: Priority, weak: boolean) => !weak && p.recall !== null && p.recall >= 0.85;
