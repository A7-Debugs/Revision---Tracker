import { describe, expect, it } from 'vitest';
import { examOf } from '@/data/syllabus';
import { addDays } from '@/lib/id';
import { dayHit, pace, streak, targetMinutes } from '@/lib/plan';
import type { SubtopicState } from '@/lib/types';
import { AA_IDS, settings } from '@/test/fixtures';
import { calibrate, schedulePlan } from './planner';

const today = '2026-11-23';
const aa = examOf('aa');
const learnedN = (n: number, from = '2026-11-09'): SubtopicState[] =>
  AA_IDS.slice(0, n).map((id, i) => ({ id, learnedAt: addDays(from, i % 14), weak: false }));

describe('capacity', () => {
  it('uses weekday availability, short days and unavailable periods', () => {
    const s = settings({ shortDays: ['2026-11-24'], unavailable: [{ id: 'x', from: '2026-11-25', to: '2026-11-27', reason: 'Ill' }] });
    expect(targetMinutes(s, today)).toBe(90); // Monday
    expect(targetMinutes(s, '2026-11-29')).toBe(120); // Sunday
    expect(targetMinutes(s, '2026-11-24')).toBe(20);
    expect(targetMinutes(s, '2026-11-26')).toBe(0);
  });
  it('unavailable days never break a streak', () => {
    const s = settings({ unavailable: [{ id: 'x', from: '2026-11-20', to: '2026-11-21', reason: 'Ill' }] });
    expect(dayHit(0, 0)).toBe('rest');
    const byDate = new Map([
      ['2026-11-18', 90],
      ['2026-11-19', 90],
      ['2026-11-22', 120],
      ['2026-11-23', 90],
    ]);
    expect(streak(s, byDate, today)).toBe(4);
  });
});

describe('pace quota', () => {
  it('never asks for more than the day can hold, however far behind', () => {
    const s = settings();
    const p = pace(s, aa, learnedN(20), today, 18);
    expect(p.capacityToday).toBe(Math.floor((90 * 0.5) / 18));
    expect(p.quotaToday).toBeLessThanOrEqual(p.capacityToday);
    expect(p.required).toBeGreaterThan(p.capacityToday); // badly behind, yet the quota stays capped
  });
  it('gives nothing to learn on an unavailable day', () => {
    const s = settings({ unavailable: [{ id: 'x', from: today, to: today, reason: 'Ill' }] });
    expect(pace(s, aa, learnedN(20), today).quotaToday).toBe(0);
  });
});

describe('backward plan', () => {
  it('reserves practice, final revision and contingency before the exam', () => {
    const plan = schedulePlan({ settings: settings(), exam: aa, states: learnedN(60), sessions: [], reviews: [], today });
    const kinds = plan.phases.map((p) => p.kind);
    expect(kinds).toEqual(['learning', 'contingency', 'practice', 'final']);
    const final = plan.phases.find((p) => p.kind === 'final')!;
    expect(final.to).toBe('2027-06-06');
    expect(final.days).toBeGreaterThanOrEqual(7);
    expect(plan.phases.find((p) => p.kind === 'practice')!.days).toBeGreaterThanOrEqual(14);
    expect(plan.recommendedLearnBy < '2027-06-07').toBe(true);
  });
  it('flags a learn-by date that leaves too little exam preparation', () => {
    const s = settings();
    s.exams.aa.learnBy = '2027-05-31';
    const plan = schedulePlan({ settings: s, exam: aa, states: learnedN(60), sessions: [], reviews: [], today });
    expect(plan.prepDays).toBeLessThan(plan.recommendedPrepDays);
    expect(plan.phases.find((p) => p.kind === 'learning')!.to).toBe(plan.recommendedLearnBy);
  });
  it('is at risk when available time cannot cover the syllabus', () => {
    const s = settings({ availability: { weekdayMinutes: [20, 20, 20, 20, 20, 20, 20], sessionMinutes: 20 } });
    const plan = schedulePlan({ settings: s, exam: aa, states: learnedN(60), sessions: [], reviews: [], today });
    expect(plan.status).toBe('at-risk');
    expect(plan.options.some((o) => o.title.startsWith('Add ~'))).toBe(true);
    // Never suggests a learn-by date that leaves no time for exam practice.
    expect(plan.options.some((o) => o.title.startsWith('Move learn-by'))).toBe(false);
    expect(plan.options.some((o) => o.title.includes('next exam sitting'))).toBe(true);
  });
  it('does not let illness days drag down the recent pace', () => {
    const states = learnedN(14, '2026-11-02');
    const ill = settings({ unavailable: [{ id: 'x', from: '2026-11-16', to: '2026-11-22', reason: 'Ill' }] });
    const plain = schedulePlan({ settings: settings(), exam: aa, states, sessions: [], reviews: [], today });
    const marked = schedulePlan({ settings: ill, exam: aa, states, sessions: [], reviews: [], today });
    expect(marked.pace.recentRate).toBeGreaterThan(plain.pace.recentRate);
  });
  it('is on track or ahead with plenty of time and a good pace', () => {
    const s = settings({ availability: { weekdayMinutes: [240, 240, 240, 240, 240, 240, 240], sessionMinutes: 60 } });
    const states = AA_IDS.slice(0, 200).map((id, i) => ({ id, learnedAt: addDays('2026-11-10', i % 14), weak: false }));
    const plan = schedulePlan({ settings: s, exam: aa, states, sessions: [], reviews: [], today });
    expect(['on-track', 'ahead']).toContain(plan.status);
  });
  it('re-plans when the exam date moves', () => {
    const s = settings();
    const before = schedulePlan({ settings: s, exam: aa, states: learnedN(60), sessions: [], reviews: [], today });
    s.exams.aa.examDate = '2027-03-01';
    s.exams.aa.learnBy = '2027-01-31';
    const after = schedulePlan({ settings: s, exam: aa, states: learnedN(60), sessions: [], reviews: [], today });
    expect(after.phases.at(-1)!.to).toBe('2027-02-28');
    expect(after.feasibility).toBeLessThan(before.feasibility);
  });
});

describe('calibration', () => {
  it('measures minutes per subtopic from your own logs', () => {
    const states = learnedN(20);
    const sessions = [{ id: '1', date: '2026-11-10', minutes: 400, kind: 'learn' as const, exam: 'aa' as const, chapter: 1, note: '', createdAt: 0 }];
    expect(calibrate('aa', sessions, states, []).minutesPerSubtopic).toBe(20);
    expect(calibrate('aa', [], states, []).fromLogs.learning).toBe(false);
  });
});
