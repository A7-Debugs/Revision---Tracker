import { describe, expect, it } from 'vitest';
import { card } from '@/test/fixtures';
import { rollup, subtopicMastery } from './mastery';

const ID = 'aa:241-statutory-regulation';
const today = '2026-11-23';
const learned = { id: ID, learnedAt: '2026-10-20', weak: false };
const good = (date: string) => ({ rating: 3 as const, outcome: 'complete' as const, date, retrievability: 0.9 });

describe('mastery', () => {
  it('is not started until learned', () => {
    expect(subtopicMastery({ state: undefined, card: undefined, logs: [], chapterResults: [], subtopicId: ID, today }).status).toBe('not-started');
  });
  it('reading alone is only Learning', () => {
    const m = subtopicMastery({ state: learned, card: card(ID, { reps: 0, stability: 0 }), logs: [], chapterResults: [], subtopicId: ID, today });
    expect(m.status).toBe('learning');
    expect(m.score).toBeLessThan(20);
  });
  it('a forgotten item being re-learned is Consolidating, not Learning', () => {
    const m = subtopicMastery({
      state: learned,
      card: card(ID, { stability: 2.5, lapses: 1, lastReview: '2026-11-22' }),
      logs: [good('2026-11-01'), { rating: 1, outcome: 'incorrect', date: '2026-11-22', retrievability: 0.7 }],
      chapterResults: [],
      subtopicId: ID,
      today,
    });
    expect(m.status).toBe('consolidating');
  });
  it('a failed last attempt drops back to Consolidating', () => {
    const m = subtopicMastery({
      state: learned,
      card: card(ID, { stability: 15, lastReview: '2026-11-22' }),
      logs: [good('2026-11-01'), { rating: 1, outcome: 'incorrect', date: '2026-11-22', retrievability: 0.8 }],
      chapterResults: [],
      subtopicId: ID,
      today,
    });
    expect(m.status).toBe('consolidating');
  });
  it('durable memory without application evidence is Strong, not Exam ready', () => {
    const c = card(ID, { stability: 40, lastReview: '2026-11-21' });
    const logs = [good('2026-11-01'), good('2026-11-10'), good('2026-11-21')];
    const m = subtopicMastery({ state: learned, card: c, logs, chapterResults: [], subtopicId: ID, today });
    expect(m.status).toBe('strong');
    const ready = subtopicMastery({ state: learned, card: c, logs, chapterResults: [{ date: '2026-11-15', score: 8, maxScore: 10 }], subtopicId: ID, today });
    expect(ready.status).toBe('exam-ready');
  });
  it('a missed quiz question on the subtopic blocks Exam ready', () => {
    const c = card(ID, { stability: 40, lastReview: '2026-11-10' });
    const logs = [good('2026-11-01'), good('2026-11-05'), good('2026-11-10')];
    const m = subtopicMastery({
      state: learned,
      card: c,
      logs,
      chapterResults: [{ date: '2026-11-15', score: 8, maxScore: 10, missed: [{ q: 3, subtopicId: ID }] }],
      subtopicId: ID,
      today,
    });
    expect(m.status).not.toBe('exam-ready');
    expect(m.components.application).toBe(0);
  });
  it('rolls up counts and mean score', () => {
    const r = rollup([
      { status: 'learning', score: 10, components: { retention: 0, durability: 0, accuracy: 0, application: 0 }, recentAccuracy: null, application: null },
      { status: 'not-started', score: 0, components: { retention: 0, durability: 0, accuracy: 0, application: 0 }, recentAccuracy: null, application: null },
    ]);
    expect(r.count.learning).toBe(1);
    expect(r.score).toBe(5);
  });
});
