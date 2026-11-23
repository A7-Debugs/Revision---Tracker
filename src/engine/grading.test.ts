import { describe, expect, it } from 'vitest';
import { schedule } from '@/lib/srs';
import { calibration, OUTCOMES, outcomeOf } from './grading';

const ctx = { today: '2026-11-23', examDate: '2027-06-07', desiredRetention: 0.9 };

describe('review outcomes', () => {
  it('order next intervals Incorrect < Partial < Difficult < Complete < Easy', () => {
    const c = { stability: 12, difficulty: 6, lastReview: '2026-11-11', reps: 4 };
    const iv = OUTCOMES.map((o) => schedule(c, o.grade, ctx, o.intervalFactor).interval);
    for (let i = 1; i < iv.length; i++) expect(iv[i]).toBeGreaterThan(iv[i - 1]);
  });
  it('partial keeps the Hard memory update but reviews sooner', () => {
    const c = { stability: 12, difficulty: 6, lastReview: '2026-11-11', reps: 4 };
    const hard = schedule(c, 2, ctx);
    const partial = schedule(c, 2, ctx, 0.5);
    expect(partial.stability).toBe(hard.stability);
    expect(partial.interval).toBeLessThan(hard.interval);
  });
  it('reads outcomes from older logs that only have a grade', () => {
    expect(outcomeOf({ rating: 1 })).toBe('incorrect');
    expect(outcomeOf({ rating: 2 })).toBe('difficult');
    expect(outcomeOf({ rating: 3, outcome: 'partial' })).toBe('partial');
  });
  it('measures confidence calibration', () => {
    const c = calibration([
      { rating: 3, confidence: 'sure' },
      { rating: 1, confidence: 'sure' },
      { rating: 1, confidence: 'unsure' },
    ]);
    expect(c.sureAccuracy).toBe(0.5);
    expect(c.unsureAccuracy).toBe(0);
  });
});
