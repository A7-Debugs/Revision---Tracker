import { describe, expect, it } from 'vitest';
import { intervalFor, maxInterval, retrievability, schedule, targetRetention } from './srs';
import { addDays } from './id';

const ctx = { today: '2026-11-23', examDate: '2027-06-07', desiredRetention: 0.9 };

describe('FSRS core', () => {
  it('recall is 90% after exactly one stability-length', () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 6);
    expect(intervalFor(10, 0.9)).toBeCloseTo(10, 6);
  });
  it('recall decays with time and never goes below 0', () => {
    expect(retrievability(0, 5)).toBe(1);
    expect(retrievability(30, 5)).toBeLessThan(retrievability(10, 5));
    expect(retrievability(10000, 1)).toBeGreaterThan(0);
  });
  it('first-review stability rises with grade', () => {
    const s = ([1, 2, 3, 4] as const).map((g) => schedule(null, g, ctx).stability);
    expect(s).toEqual([...s].sort((a, b) => a - b));
  });
  it('a successful review on time lengthens stability; a lapse shortens it', () => {
    const c = { stability: 10, difficulty: 5, lastReview: '2026-11-13', reps: 3 };
    expect(schedule(c, 3, ctx).stability).toBeGreaterThan(10);
    expect(schedule(c, 1, ctx).stability).toBeLessThan(10);
  });
  it('never schedules past the exam and tightens in the final weeks', () => {
    expect(maxInterval({ ...ctx, today: '2027-05-30' })).toBeLessThanOrEqual(7);
    expect(maxInterval({ ...ctx, today: '2027-06-05' })).toBe(1);
    const c = { stability: 400, difficulty: 2, lastReview: '2027-04-01', reps: 8 };
    // 37 days out: the next review must still land at least a week before the exam.
    const r = schedule(c, 4, { ...ctx, today: '2027-05-01' });
    expect(addDays('2027-05-01', r.interval) <= '2027-05-31').toBe(true);
    // 20 days out: everything cycles within 10 days.
    expect(schedule(c, 4, { ...ctx, today: '2027-05-18' }).interval).toBeLessThanOrEqual(10);
  });

  it('adaptive target recall: 85% far from the exam, 90% in the last 8 weeks, or a fixed choice', () => {
    const s = { desiredRetention: 0.95 };
    expect(targetRetention(s, '2027-06-07', '2026-11-28')).toBe(0.85);
    expect(targetRetention(s, '2027-06-07', '2027-04-20')).toBe(0.9);
    expect(targetRetention({ ...s, retentionMode: 'fixed' }, '2027-06-07', '2026-11-28')).toBe(0.95);
    // Lower target → longer interval for the same memory.
    expect(intervalFor(10, 0.85)).toBeGreaterThan(intervalFor(10, 0.9) * 1.5);
  });
});
