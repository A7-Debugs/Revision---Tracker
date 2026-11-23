import type { Card, MockResult, ReviewLog, SubtopicState } from '@/lib/types';
import { cardRetention, isReviewed } from '@/lib/srs';
import { addDays } from '@/lib/id';
import { accuracyOf, outcomeOf } from './grading';

/**
 * Evidence-based mastery. A subtopic is never "mastered" for having been read: each status needs evidence.
 *
 *   Not started   not learned yet
 *   Learning      learned, not yet reviewed, or memory still lasts < 3 days (never forgotten)
 *   Consolidating memory lasts < 10 days, being re-learned after a lapse, or the last attempt missed key content
 *   Developing    memory 10–21 days, or recent recall accuracy below 80%
 *   Strong        memory ≥ 21 days, recent accuracy ≥ 80%, current recall ≥ 85%
 *   Exam ready    Strong + application evidence: a chapter quiz / exam-style result ≥ 70% in the last 60 days,
 *                 with no missed question on this subtopic since its last successful review
 *
 * The 0–100 score combines the same evidence so progress within a status is visible:
 *   retention 35 (recall now) · durability 25 (stability / 30 days) · accuracy 20 (last 3 reviews) · application 20
 */

export type MasteryStatus = 'not-started' | 'learning' | 'consolidating' | 'developing' | 'strong' | 'exam-ready';

export const STATUS_ORDER: MasteryStatus[] = ['not-started', 'learning', 'consolidating', 'developing', 'strong', 'exam-ready'];

export const STATUS_LABEL: Record<MasteryStatus, string> = {
  'not-started': 'Not started',
  learning: 'Learning',
  consolidating: 'Consolidating',
  developing: 'Developing',
  strong: 'Strong',
  'exam-ready': 'Exam ready',
};

export interface Mastery {
  status: MasteryStatus;
  score: number; // 0..100
  components: { retention: number; durability: number; accuracy: number; application: number }; // each 0..1
  /** Recall accuracy over the last 3 graded reviews, or null with none. */
  recentAccuracy: number | null;
  /** Best application evidence for the chapter (0..1) in the last 60 days, or null. */
  application: number | null;
}

export interface MasteryEvidence {
  state: SubtopicState | undefined;
  card: Card | undefined;
  /** Reviews of this subtopic, oldest first. */
  logs: Pick<ReviewLog, 'rating' | 'outcome' | 'accuracy' | 'date' | 'retrievability'>[];
  /** Chapter-level results (quizzes, exam-style questions) for this subtopic's chapter. */
  chapterResults: Pick<MockResult, 'date' | 'score' | 'maxScore' | 'missed'>[];
  subtopicId: string;
  today: string;
}

export function subtopicMastery(e: MasteryEvidence): Mastery {
  const empty = { retention: 0, durability: 0, accuracy: 0, application: 0 };
  if (!e.state?.learnedAt) return { status: 'not-started', score: 0, components: empty, recentAccuracy: null, application: null };

  const since = addDays(e.today, -60);
  const recent = e.chapterResults.filter((r) => r.date >= since && r.maxScore > 0);
  const application = recent.length ? Math.max(...recent.map((r) => r.score / r.maxScore)) : null;
  const graded = e.logs.filter((l) => l.retrievability !== null || l.outcome);
  const last3 = graded.slice(-3);
  const recentAccuracy = last3.length ? last3.reduce((a, l) => a + accuracyOf(l), 0) / last3.length : null;
  const card = e.card && isReviewed(e.card) ? e.card : undefined;
  const recall = card ? cardRetention(card, e.today) : 0;
  const stability = card?.stability ?? 0;
  const lastLog = graded.at(-1);
  const lastFailed = lastLog ? ['incorrect', 'partial'].includes(outcomeOf(lastLog)) : false;
  const lastSuccess = [...graded].reverse().find((l) => !['incorrect', 'partial'].includes(outcomeOf(l)));
  const missedSince = e.chapterResults.some(
    (r) => (r.missed ?? []).some((m) => m.subtopicId === e.subtopicId) && (!lastSuccess || r.date >= lastSuccess.date),
  );

  const components = {
    retention: recall,
    durability: Math.min(1, stability / 30),
    accuracy: recentAccuracy ?? 0,
    application: missedSince ? 0 : (application ?? 0),
  };
  const score = Math.round(100 * (0.35 * components.retention + 0.25 * components.durability + 0.2 * components.accuracy + 0.2 * components.application));

  let status: MasteryStatus;
  // Never consolidated → Learning; a forgotten item being re-learned is Consolidating, not back to square one.
  if (!card || (stability < 3 && card.lapses === 0)) status = 'learning';
  else if (stability < 10 || lastFailed) status = 'consolidating';
  else if (stability < 21 || (recentAccuracy ?? 0) < 0.8) status = 'developing';
  else if (recall < 0.85 || application === null || application < 0.7 || missedSince) status = 'strong';
  else status = 'exam-ready';
  // A strong memory with poor recall right now is still only developing.
  if (status === 'strong' && recall < 0.85) status = 'developing';

  return { status, score, components, recentAccuracy, application };
}

export interface MasteryRollup {
  count: Record<MasteryStatus, number>;
  total: number;
  /** Mean score over all subtopics (not started = 0). */
  score: number;
}

export function rollup(items: Mastery[]): MasteryRollup {
  const count = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<MasteryStatus, number>;
  for (const m of items) count[m.status]++;
  return { count, total: items.length, score: items.length ? Math.round(items.reduce((a, m) => a + m.score, 0) / items.length) : 0 };
}
