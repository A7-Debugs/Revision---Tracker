import { describe, expect, it } from 'vitest';
import { card } from '@/test/fixtures';
import { isHighPriority, isSafeToDefer, reviewPriority } from './priority';

const today = '2026-11-23';
const base = { today, weak: false, position: 0.5 };
const ID = 'aa:241-statutory-regulation';

describe('review priority', () => {
  it('ranks lower predicted recall higher', () => {
    const fresh = reviewPriority(card(ID, { stability: 30, lastReview: '2026-11-20', due: '2026-11-23' }), base);
    const faded = reviewPriority(card(ID, { stability: 3, lastReview: '2026-11-05', due: '2026-11-08' }), base);
    expect(faded.score).toBeGreaterThan(fresh.score);
    expect(faded.recall!).toBeLessThan(0.7);
  });
  it('ranks weak and failed items higher', () => {
    const c = card(ID, { due: today });
    expect(reviewPriority(c, { ...base, weak: true }).score).toBeGreaterThan(reviewPriority(c, base).score);
    expect(reviewPriority({ ...c, lastOutcome: 'incorrect' }, base).score).toBeGreaterThan(reviewPriority(c, base).score);
  });
  it('ranks first reviews and earlier (foundation) material higher', () => {
    const c = card(ID, { due: today });
    expect(reviewPriority({ ...c, reps: 0, lastReview: '2026-11-22' }, base).score).toBeGreaterThan(reviewPriority(c, base).score);
    expect(reviewPriority(c, { ...base, position: 0 }).score).toBeGreaterThan(reviewPriority(c, { ...base, position: 1 }).score);
  });
  it('uses exam weighting when known', () => {
    const c = card(ID, { due: today });
    expect(reviewPriority(c, { ...base, weight: 1 }).score).toBeGreaterThan(reviewPriority(c, { ...base, weight: 0 }).score);
  });
  it('classifies high-priority and safe-to-defer items', () => {
    const solid = reviewPriority(card(ID, { stability: 60, lastReview: '2026-11-20', due: today }), base);
    expect(isSafeToDefer(solid, false)).toBe(true);
    expect(isSafeToDefer(solid, true)).toBe(false);
    const faded = reviewPriority(card(ID, { stability: 2, lastReview: '2026-11-01', due: '2026-11-03' }), base);
    expect(isHighPriority(faded, false)).toBe(true);
  });
});
