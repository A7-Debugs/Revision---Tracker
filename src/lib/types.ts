import type { ExamId } from '@/data/syllabus';

export type { ExamId };

export type Rating = 1 | 2 | 3 | 4; // FSRS grades: Again, Hard, Good, Easy

/** What actually happened in a review — richer than the FSRS grade (see engine/grading.ts). */
export type Outcome = 'incorrect' | 'partial' | 'difficult' | 'complete' | 'easy';
export type Confidence = 'sure' | 'unsure';

/** Per-subtopic learning state. Static syllabus content lives in data/syllabus.ts. */
export interface SubtopicState {
  id: string; // "<exam>:<slug>"
  learnedAt: string | null; // YYYY-MM-DD
  weak: boolean;
}

/**
 * Spaced-repetition card — one per subtopic, created when the subtopic is ticked as learned (first review the
 * next day). `reps === 0` means it hasn't been rated yet, so stability/difficulty aren't meaningful.
 */
export interface Card {
  id: string; // subtopic id, e.g. "aa:241-statutory-regulation"
  sectionId: string;
  exam: ExamId;
  chapter: number;
  stability: number; // days until recall probability falls to 90%
  difficulty: number; // 1..10
  due: string; // YYYY-MM-DD
  lastReview: string; // YYYY-MM-DD
  reps: number;
  lapses: number;
  createdAt: string;
  /** Most recent review outcome (absent on cards reviewed before outcomes existed). */
  lastOutcome?: Outcome;
}

export interface ReviewLog {
  id: string;
  cardId: string;
  exam: ExamId;
  chapter: number;
  date: string;
  ts: number;
  rating: Rating;
  elapsedDays: number;
  retrievability: number | null; // predicted recall at review time (null for the first rating)
  // cardId was a section id before cards became per-subtopic; those older logs still count towards chapter stats.
  stability: number; // after review
  // Added with richer grading; absent on older logs (derive with outcomeOf()).
  outcome?: Outcome;
  accuracy?: number; // 0..1 share of the content recalled
  confidence?: Confidence; // how sure you were before checking
  recallMs?: number; // time from seeing the prompt to revealing the answer
}

export type StudyKind = 'learn' | 'review' | 'flashcards' | 'questions' | 'mock';

export const KIND_LABEL: Record<StudyKind, string> = {
  learn: 'Learning new content',
  review: 'Spaced-repetition reviews',
  flashcards: 'Study Hub flashcards',
  questions: 'Question practice',
  mock: 'Mock exam',
};

/** Kinds that are always about one chapter, so they must say which — otherwise they can't feed chapter stats. */
export const CHAPTER_REQUIRED: StudyKind[] = ['learn', 'flashcards', 'questions'];

export interface StudySession {
  id: string;
  date: string;
  minutes: number;
  kind: StudyKind;
  exam: ExamId;
  chapter: number | null;
  note: string;
  createdAt: number;
}

export type MockKind = 'chapter-quiz' | 'section-a' | 'section-b' | 'full-mock' | 'past-paper';

export interface MockResult {
  id: string;
  date: string;
  kind: MockKind;
  exam: ExamId;
  title: string;
  chapter: number | null;
  score: number;
  maxScore: number;
  /** Questions answered wrongly, each optionally linked to the subtopic it tested. */
  missed?: { q: number; subtopicId: string | null }[];
  notes: string;
  createdAt: number;
}

export type Level = 1 | 2 | 3 | 4 | 5;

/** Time you can study, used for every capacity calculation. */
export interface Availability {
  weekdayMinutes: number[]; // index 0 = Sunday … 6 = Saturday
  sessionMinutes: number; // preferred length of one sitting
}

/** Illness, holidays, exams at work… capacity is zero and streaks are unaffected. */
export interface UnavailablePeriod {
  id: string;
  from: string;
  to: string;
  reason: string;
}

export interface ExamPlan {
  examDate: string;
  learnBy: string; // date by which all new content should be covered
  startFrom: string; // when new-content quotas begin for this exam
  /** Exam format, e.g. "3-hour computer-based exam: 15 OT questions + 3 constructed response". */
  format?: string;
  /** Mark you're aiming for, in % (pass mark is 50 for ACCA). */
  targetScore?: number;
  /** Optional exam weighting per chapter (0..1); unweighted chapters count as average. */
  weights?: Record<number, number>;
  /** Optional light read-ahead of foundation chapters on days off, before the main start. */
  preview?: { from: string; to: string; chapters: number[]; perDayOff: number; enabled: boolean };
}

export interface Settings {
  id: 'main';
  exams: Record<ExamId, ExamPlan>;
  /** Exam shown across the app. 'auto' = the next exam you'll sit. */
  focus: ExamId | 'auto';
  daysOff: number[]; // 0 = Sunday … 6 = Saturday
  /** Dates marked as short days (e.g. long shifts): the target drops to SHORT_DAY_MINUTES and the streak survives. */
  shortDays?: string[];
  /** When set, replaces level-based targets as the source of daily capacity. */
  availability?: Availability;
  unavailable?: UnavailablePeriod[];
  level: Level;
  levelSince: string;
  desiredRetention: number; // 0.8..0.95 — used when retentionMode is 'fixed'
  /**
   * 'adaptive' (default when absent): aim for 85% recall while the exam is more than 8 weeks away, 90% after.
   * 'fixed': always use desiredRetention.
   */
  retentionMode?: 'adaptive' | 'fixed';
  startedAt: string;
}
