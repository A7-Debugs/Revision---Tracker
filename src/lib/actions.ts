import { db } from './db';
import { newId, todayStr, addDays, daysBetween } from './id';
import { schedule, targetRetention, type ScheduleContext } from './srs';
import type { Card, Confidence, MockResult, Outcome, ReviewLog, Settings, StudySession, SubtopicState } from './types';
import { isFailure, OUTCOME, outcomeOf } from '@/engine/grading';
import { SECTION_BY_ID, SUBTOPIC_BY_ID } from '@/data/syllabus';

/** A fresh, never-rated card: first review the day after the subtopic was learned. */
function newCard(subtopicId: string, learnedAt: string): Card {
  const t = SUBTOPIC_BY_ID.get(subtopicId)!;
  return {
    id: subtopicId,
    sectionId: t.sectionId,
    exam: t.exam,
    chapter: t.chapter,
    stability: 0,
    difficulty: 0,
    due: addDays(learnedAt, 1),
    lastReview: learnedAt,
    reps: 0,
    lapses: 0,
    createdAt: learnedAt,
  };
}

/** Ticking a subtopic as learned creates its review card straight away, so nothing can fall through the cracks. */
export async function setLearned(id: string, learned: boolean): Promise<void> {
  const today = todayStr();
  await db.transaction('rw', db.subtopics, db.cards, async () => {
    const cur = await db.subtopics.get(id);
    await db.subtopics.put({ id, weak: cur?.weak ?? false, learnedAt: learned ? today : null });
    const card = await db.cards.get(id);
    if (learned && !card) await db.cards.put(newCard(id, today));
    if (!learned && card && card.reps === 0) await db.cards.delete(id);
  });
}

export async function setWeak(id: string, weak: boolean): Promise<void> {
  const cur = await db.subtopics.get(id);
  await db.subtopics.put({ id, learnedAt: cur?.learnedAt ?? null, weak });
}

export async function toggleWeak(id: string): Promise<void> {
  const cur = await db.subtopics.get(id);
  await setWeak(id, !(cur?.weak ?? false));
}

/**
 * Record a review of one subtopic card.
 *
 * The outcome maps onto FSRS (see engine/grading.ts). Weak flags look after themselves: two struggling reviews in a
 * row (incorrect / partial / difficult, at least one of them a failure) flag it; two complete/easy in a row clear it.
 * `today` is injectable for tests.
 */
export async function rateCard(
  cardId: string,
  outcome: Outcome,
  settings: Settings,
  extra: { confidence?: Confidence; recallMs?: number } = {},
  today = todayStr(),
): Promise<Card> {
  const t = SUBTOPIC_BY_ID.get(cardId)!;
  const def = OUTCOME[outcome];
  const examDate = settings.exams[t.exam].examDate;
  const ctx: ScheduleContext = { today, examDate, desiredRetention: targetRetention(settings, examDate, today) };
  const existing = (await db.cards.get(cardId)) ?? newCard(cardId, addDays(today, -1));
  const res = schedule(existing, def.grade, ctx, def.intervalFactor);
  const card: Card = {
    ...existing,
    stability: res.stability,
    difficulty: res.difficulty,
    due: addDays(today, res.interval),
    lastReview: today,
    reps: existing.reps + 1,
    lapses: existing.lapses + (def.grade === 1 && existing.reps > 0 ? 1 : 0),
    lastOutcome: outcome,
  };
  await db.transaction('rw', db.cards, db.reviews, db.subtopics, async () => {
    const prev = (await db.reviews.where('cardId').equals(cardId).sortBy('ts')).at(-1);
    await db.cards.put(card);
    await db.reviews.add({
      id: newId(),
      cardId,
      exam: t.exam,
      chapter: t.chapter,
      date: today,
      ts: Date.now(),
      rating: def.grade,
      outcome,
      accuracy: def.accuracy,
      ...(extra.confidence ? { confidence: extra.confidence } : {}),
      ...(extra.recallMs !== undefined ? { recallMs: Math.round(extra.recallMs) } : {}),
      elapsedDays: existing.reps > 0 ? Math.max(0, daysBetween(existing.lastReview, today)) : 0,
      retrievability: res.retrievability,
      stability: res.stability,
    });
    if (prev) {
      const a = outcomeOf(prev);
      const struggling = (o: Outcome) => o === 'incorrect' || o === 'partial' || o === 'difficult';
      const state = await db.subtopics.get(cardId);
      if (struggling(a) && struggling(outcome) && (isFailure(a) || isFailure(outcome)) && !state?.weak)
        await db.subtopics.put({ id: cardId, learnedAt: state?.learnedAt ?? today, weak: true });
      if (!struggling(a) && !struggling(outcome) && state?.weak) await db.subtopics.put({ id: cardId, learnedAt: state.learnedAt, weak: false });
    }
  });
  return card;
}

export async function logSession(s: Omit<StudySession, 'id' | 'createdAt'>): Promise<void> {
  await db.sessions.add({ ...s, id: newId(), createdAt: Date.now() });
}

export async function updateSession(id: string, patch: Partial<StudySession>): Promise<void> {
  await db.sessions.update(id, patch);
}

export async function deleteSession(id: string): Promise<void> {
  await db.sessions.delete(id);
}

/**
 * Save a mock / quiz result. Every missed question linked to a subtopic flags that subtopic as weak and
 * brings its card forward to today, so the gap gets re-studied while the mistake is fresh.
 */
export async function saveMock(m: Omit<MockResult, 'id' | 'createdAt'> & { id?: string }): Promise<number> {
  const today = todayStr();
  const linked = [...new Set((m.missed ?? []).map((x) => x.subtopicId).filter((x): x is string => !!x))];
  await db.transaction('rw', db.mocks, db.subtopics, db.cards, async () => {
    await db.mocks.put({ ...m, id: m.id ?? newId(), createdAt: Date.now() });
    for (const id of linked) {
      const state = await db.subtopics.get(id);
      await db.subtopics.put({ id, learnedAt: state?.learnedAt ?? null, weak: true });
      const card = await db.cards.get(id);
      if (card && card.due > today) await db.cards.update(id, { due: today });
    }
  });
  return linked.length;
}

export async function deleteMock(id: string): Promise<void> {
  await db.mocks.delete(id);
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  await db.settings.update('main', patch);
}

export async function toggleShortDay(settings: Settings, date: string): Promise<void> {
  const days = settings.shortDays ?? [];
  await updateSettings({ shortDays: days.includes(date) ? days.filter((x) => x !== date) : [...days, date] });
}

/**
 * Bring stored cards in line with the one-card-per-subtopic model. Idempotent; runs at start-up so it also
 * fixes restored backups. It:
 *  - splits old per-section cards into one card per learned subtopic, keeping the section's memory state
 *    (and flags the subtopics weak if the section's last two ratings were Hard/Again);
 *  - creates cards for learned subtopics that have none;
 *  - removes never-rated cards for subtopics that are no longer learned or no longer exist.
 */
const BACKFILL_PER_DAY = 15;

export async function repairCards(): Promise<void> {
  await db.transaction('rw', db.cards, db.subtopics, db.reviews, async () => {
    const cards = await db.cards.toArray();
    const states = await db.subtopics.toArray();
    const learned = new Map(states.filter((s) => s.learnedAt).map((s) => [s.id, s]));
    const have = new Set(cards.map((c) => c.id));
    const put: Card[] = [];
    const del: string[] = [];
    const weak: SubtopicState[] = [];

    for (const c of cards) {
      const sec = SECTION_BY_ID.get(c.id);
      if (sec) {
        // Old section card → per-subtopic cards.
        const logs: ReviewLog[] = await db.reviews.where('cardId').equals(c.id).sortBy('ts');
        const struggling = logs.length >= 2 && logs.slice(-2).every((r) => r.rating <= 2);
        for (const t of sec.subtopics) {
          const st = learned.get(t.id);
          if (!st || have.has(t.id)) continue;
          put.push({ ...c, id: t.id, sectionId: sec.id });
          have.add(t.id);
          if (struggling && !st.weak) weak.push({ ...st, weak: true });
        }
        del.push(c.id);
      } else if (!SUBTOPIC_BY_ID.has(c.id) || (c.reps === 0 && !learned.has(c.id))) {
        del.push(c.id);
      } else if (!c.sectionId) {
        put.push({ ...c, sectionId: SUBTOPIC_BY_ID.get(c.id)!.sectionId });
      }
    }
    // Learned subtopics with no card get one. Backfilled first reviews are spread out (max BACKFILL_PER_DAY a day
    // from today) so a big backlog doesn't land in a single session.
    const today = todayStr();
    const missing = [...learned.values()]
      .filter((st) => !have.has(st.id) && SUBTOPIC_BY_ID.has(st.id))
      .sort((a, b) => a.learnedAt!.localeCompare(b.learnedAt!));
    let backlog = 0;
    for (const st of missing) {
      const card = newCard(st.id, st.learnedAt!);
      if (card.due <= today) card.due = addDays(today, Math.floor(backlog++ / BACKFILL_PER_DAY));
      put.push(card);
      have.add(st.id);
    }
    if (del.length) await db.cards.bulkDelete(del);
    if (put.length) await db.cards.bulkPut(put);
    if (weak.length) await db.subtopics.bulkPut(weak);
  });
}

/** Mark a period unavailable (illness, holiday…): no targets, no streak penalty, the plan works around it. */
export async function addUnavailable(settings: Settings, from: string, to: string, reason: string): Promise<void> {
  const list = settings.unavailable ?? [];
  await updateSettings({ unavailable: [...list, { id: newId(), from, to: to < from ? from : to, reason: reason.trim() || 'Unavailable' }].sort((a, b) => a.from.localeCompare(b.from)) });
}

export async function removeUnavailable(settings: Settings, id: string): Promise<void> {
  await updateSettings({ unavailable: (settings.unavailable ?? []).filter((u) => u.id !== id) });
}
