import type { Card, Settings } from '@/lib/types';
import { SUBTOPIC_BY_ID } from '@/data/syllabus';

export function settings(patch: Partial<Settings> = {}): Settings {
  return {
    id: 'main',
    exams: {
      aa: { examDate: '2027-06-07', learnBy: '2027-04-04', startFrom: '2026-10-13' },
      tx: { examDate: '2027-09-06', learnBy: '2027-08-08', startFrom: '2027-06-10' },
    },
    focus: 'auto',
    daysOff: [],
    level: 3,
    levelSince: '2026-10-13',
    desiredRetention: 0.9,
    startedAt: '2026-10-13',
    availability: { weekdayMinutes: [120, 90, 90, 90, 90, 90, 120], sessionMinutes: 45 },
    ...patch,
  };
}

/** A reviewed card for a real AA subtopic. */
export function card(id: string, patch: Partial<Card> = {}): Card {
  const t = SUBTOPIC_BY_ID.get(id);
  if (!t) throw new Error(`unknown subtopic ${id}`);
  return {
    id,
    sectionId: t.sectionId,
    exam: t.exam,
    chapter: t.chapter,
    stability: 10,
    difficulty: 5,
    due: '2026-11-20',
    lastReview: '2026-11-10',
    reps: 3,
    lapses: 0,
    createdAt: '2026-10-20',
    ...patch,
  };
}

export const AA_IDS = [...SUBTOPIC_BY_ID.keys()].filter((k) => k.startsWith('aa:'));
