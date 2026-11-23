import { describe, expect, it } from 'vitest';
import { addDays } from '@/lib/id';
import { AA_IDS, card } from '@/test/fixtures';
import { learningFactor, planReviews } from './workload';

const today = '2026-11-23';
const ctx = () => ({ position: 0.5 });

function backlog(n: number, overdueBy = 10) {
  return AA_IDS.slice(0, n).map((id, i) =>
    card(id, { stability: 2 + (i % 20), lastReview: addDays(today, -overdueBy - 5), due: addDays(today, -overdueBy + (i % 5)) }),
  );
}

describe('review workload & recovery', () => {
  it('only plans what fits today, highest priority first', () => {
    const cards = backlog(30);
    const w = planReviews({ cards, today, weakIds: new Set([cards[29].id]), context: ctx, capacity: () => 6, minutesPerReview: 2 });
    expect(w.backlog).toBe(30);
    expect(w.today).toHaveLength(6);
    expect(w.deferred).toHaveLength(24);
    expect(w.today.map((x) => x.cardId)).toContain(cards[29].id); // weak item comes first
    const scores = w.today.map((x) => x.priority.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(w.estMinutesToday).toBe(12);
  });
  it('spreads a 30-review backlog over about five study days', () => {
    const w = planReviews({ cards: backlog(30), today, weakIds: new Set(), context: ctx, capacity: () => 6, minutesPerReview: 2 });
    expect(w.recovery).not.toBeNull();
    expect(w.recovery!.days).toBe(5);
    expect(w.recovery!.clearsOn).toBe(addDays(today, 4));
  });
  it('is not in recovery when the backlog fits', () => {
    const w = planReviews({ cards: backlog(5), today, weakIds: new Set(), context: ctx, capacity: () => 10, minutesPerReview: 2 });
    expect(w.recovery).toBeNull();
    expect(w.deferred).toHaveLength(0);
  });
  it('skips days without study time', () => {
    const blocked = new Set([addDays(today, 1), addDays(today, 2)]);
    const w = planReviews({ cards: backlog(18), today, weakIds: new Set(), context: ctx, capacity: (d) => (blocked.has(d) ? 0 : 6), minutesPerReview: 2 });
    expect(w.recovery!.days).toBe(3);
    expect(w.recovery!.clearsOn).toBe(addDays(today, 4));
  });
  it('recognises an unrealistic workload that never clears', () => {
    const cards = backlog(30);
    // A steady stream of new due reviews larger than capacity.
    const stream = AA_IDS.slice(30, 230).map((id, i) => card(id, { due: addDays(today, 1 + Math.floor(i / 5)), lastReview: today }));
    const w = planReviews({ cards: [...cards, ...stream], today, weakIds: new Set(), context: ctx, capacity: () => 3, minutesPerReview: 2 });
    expect(w.recovery!.clearsOn).toBeNull();
  });
  it('keeps at least half of new learning during recovery', () => {
    expect(learningFactor({ recovery: null, capacityToday: 6 })).toBe(1);
    expect(learningFactor({ recovery: { days: 9, clearsOn: null, perDay: 6, overflow: 100 }, capacityToday: 6 })).toBe(0.5);
    const mild = learningFactor({ recovery: { days: 2, clearsOn: today, perDay: 6, overflow: 3 }, capacityToday: 6 });
    expect(mild).toBeGreaterThan(0.5);
    expect(mild).toBeLessThan(1);
  });
});
