import type { Card } from '@/lib/types';
import { addDays } from '@/lib/id';
import { isHighPriority, isSafeToDefer, reviewPriority, type Priority, type PriorityContext } from './priority';

/**
 * Review workload with a daily capacity.
 *
 * Instead of "everything due is due today", each day gets as many reviews as fit in the time set aside for reviewing,
 * highest priority first. The rest roll forward. A day-by-day simulation (including reviews that will fall due in the
 * meantime) shows how long a backlog takes to clear, which separates a temporary interruption (clears in days) from
 * an unrealistic workload (never clears at the current capacity).
 */

export interface WorkloadItem {
  cardId: string;
  priority: Priority;
  weak: boolean;
  high: boolean;
  safe: boolean;
  first: boolean;
}

export interface WorkloadInput {
  cards: Card[];
  today: string;
  weakIds: Set<string>;
  /** Syllabus position (0..1) and exam weighting for a card. */
  context: (card: Card) => Pick<PriorityContext, 'position' | 'weight'>;
  /** Review slots available on a date (number of cards). */
  capacity: (date: string) => number;
  /** Minutes one review takes, for time estimates. */
  minutesPerReview: number;
  horizonDays?: number;
}

export interface Recovery {
  /** Study days until the backlog is cleared (including today). */
  days: number;
  /** Date the backlog is cleared, or null if it doesn't clear within the horizon at this capacity. */
  clearsOn: string | null;
  /** Reviews per day while recovering. */
  perDay: number;
  /** Reviews beyond today's capacity. */
  overflow: number;
}

export interface ReviewWorkload {
  /** Today's reviews, highest priority first. */
  today: WorkloadItem[];
  /** Due now but scheduled for later days. */
  deferred: WorkloadItem[];
  backlog: number;
  overdue: number;
  highPriority: number;
  safeToDefer: number;
  capacityToday: number;
  estMinutesToday: number;
  estMinutesBacklog: number;
  recovery: Recovery | null;
}

function item(card: Card, input: WorkloadInput, date: string): WorkloadItem {
  const weak = input.weakIds.has(card.id);
  const priority = reviewPriority(card, { today: date, weak, ...input.context(card) });
  return { cardId: card.id, priority, weak, high: isHighPriority(priority, weak), safe: isSafeToDefer(priority, weak), first: card.reps === 0 };
}

const byScore = (a: WorkloadItem, b: WorkloadItem) => b.priority.score - a.priority.score || a.cardId.localeCompare(b.cardId);

export function planReviews(input: WorkloadInput): ReviewWorkload {
  const { today } = input;
  const horizon = input.horizonDays ?? 42;
  const due = input.cards.filter((c) => c.due <= today).map((c) => item(c, input, today)).sort(byScore);
  const capacityToday = Math.max(0, Math.floor(input.capacity(today)));
  const todays = due.slice(0, capacityToday);
  const deferred = due.slice(capacityToday);

  // Simulate the following days: carried-over items compete with newly due ones, by priority on that day.
  let recovery: Recovery | null = null;
  if (deferred.length > 0) {
    const cardById = new Map(input.cards.map((c) => [c.id, c]));
    let pool: Card[] = deferred.map((d) => cardById.get(d.cardId)!);
    let taken = todays.length;
    let studyDays = 1;
    let clearsOn: string | null = null;
    for (let i = 1; i <= horizon; i++) {
      const date = addDays(today, i);
      const cap = Math.max(0, Math.floor(input.capacity(date)));
      pool = pool.concat(input.cards.filter((c) => c.due === date));
      if (cap === 0) continue;
      studyDays++;
      const ranked = pool.map((c) => item(c, input, date)).sort(byScore);
      const keep = new Set(ranked.slice(cap).map((r) => r.cardId));
      taken += Math.min(cap, ranked.length);
      pool = pool.filter((c) => keep.has(c.id));
      // Cleared once nothing that was overdue on `date` is left waiting.
      if (!pool.some((c) => c.due < date)) {
        clearsOn = date;
        break;
      }
    }
    recovery = {
      days: clearsOn ? studyDays : horizon,
      clearsOn,
      perDay: Math.round(taken / Math.max(1, studyDays)),
      overflow: deferred.length,
    };
  }

  return {
    today: todays,
    deferred,
    backlog: due.length,
    overdue: due.filter((d) => !d.first && d.priority.overdueDays > 0).length,
    highPriority: due.filter((d) => d.high).length,
    safeToDefer: due.filter((d) => d.safe).length,
    capacityToday,
    estMinutesToday: Math.round(todays.length * input.minutesPerReview),
    estMinutesBacklog: Math.round(due.length * input.minutesPerReview),
    recovery,
  };
}

/**
 * Share of today's new-learning quota to keep during recovery. New learning never stops completely (it is what
 * keeps the syllabus moving); it is trimmed in proportion to how far the backlog exceeds today's capacity.
 */
export function learningFactor(w: Pick<ReviewWorkload, 'recovery' | 'capacityToday'>): number {
  if (!w.recovery) return 1;
  const ratio = w.recovery.overflow / Math.max(1, w.capacityToday);
  return Math.max(0.5, 1 - 0.5 * Math.min(1, ratio));
}
