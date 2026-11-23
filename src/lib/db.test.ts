import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '@/test/fixtures';

/** Fresh module graph + empty database for each test. */
async function freshDb() {
  vi.resetModules();
  await Dexie.delete('revision-db');
}

describe('data preservation', () => {
  beforeEach(freshDb);

  it('upgrades a version-1 database without losing anything', async () => {
    // A database exactly as the first release wrote it (AA only, unprefixed IDs, flat exam dates).
    const v1 = new Dexie('revision-db');
    v1.version(1).stores({ subtopics: 'id, learnedAt', cards: 'id, chapter, due', reviews: 'id, cardId, chapter, date, ts', sessions: 'id, date, kind', mocks: 'id, date, kind, chapter', settings: 'id' });
    await v1.table('subtopics').bulkAdd([
      { id: '211-sources', learnedAt: '2026-10-19', weak: false },
      { id: '212-mechanisms', learnedAt: '2026-10-19', weak: false },
    ]);
    await v1.table('cards').add({ id: '2.1', chapter: 2, stability: 8, difficulty: 6, due: '2026-11-07', lastReview: '2026-10-30', reps: 3, lapses: 0, createdAt: '2026-10-21' });
    await v1.table('reviews').add({ id: 'r1', cardId: '2.1', chapter: 2, date: '2026-10-30', ts: 1, rating: 2, elapsedDays: 6, retrievability: 0.88, stability: 8 });
    await v1.table('sessions').add({ id: 's1', date: '2026-10-19', minutes: 90, kind: 'learn', chapter: 2, note: '', createdAt: 1 });
    await v1.table('settings').add({ id: 'main', examDate: '2027-03-01', learnBy: '2027-01-31', daysOff: [0, 6], level: 2, levelSince: '2026-10-13', desiredRetention: 0.9, startedAt: '2026-10-13' });
    v1.close();

    const { db } = await import('./db');
    const { repairCards } = await import('./actions');
    await repairCards();
    const subs = await db.subtopics.toArray();
    expect(subs.map((s) => s.id).sort()).toEqual(['aa:211-sources', 'aa:212-mechanisms']);
    const cards = await db.cards.toArray();
    expect(cards.map((c) => c.id).sort()).toEqual(['aa:211-sources', 'aa:212-mechanisms']);
    expect(cards.every((c) => c.stability === 8 && c.reps === 3 && c.sectionId === 'aa:2.1')).toBe(true);
    expect((await db.reviews.get('r1'))!.cardId).toBe('aa:2.1');
    expect((await db.sessions.get('s1'))!.exam).toBe('aa');
    const s = (await db.settings.get('main'))!;
    expect(s.exams.aa).toMatchObject({ examDate: '2027-03-01', learnBy: '2027-01-31' });
    expect(s.exams.tx.examDate).toBeTruthy();
    expect(s.level).toBe(2);
    db.close();
  });

  it('repair is idempotent', async () => {
    const { db, ensureSettings } = await import('./db');
    const { repairCards, setLearned } = await import('./actions');
    await ensureSettings();
    await setLearned('aa:211-sources', true);
    await repairCards();
    await repairCards();
    expect(await db.cards.count()).toBe(1);
    db.close();
  });
});

describe('recording reviews', () => {
  beforeEach(freshDb);

  it('stores outcome, confidence and recall time, and schedules by outcome', async () => {
    const { db } = await import('./db');
    const { rateCard, setLearned } = await import('./actions');
    const s = settings();
    await setLearned('aa:211-sources', true);
    await setLearned('aa:212-mechanisms', true);
    const today = '2026-11-23';
    const a = await rateCard('aa:211-sources', 'complete', s, { confidence: 'sure', recallMs: 4200 }, today);
    const b = await rateCard('aa:212-mechanisms', 'partial', s, { confidence: 'unsure' }, today);
    expect(a.lastOutcome).toBe('complete');
    expect(b.due < a.due).toBe(true);
    const logs = await db.reviews.toArray();
    expect(logs.find((l) => l.cardId === 'aa:211-sources')).toMatchObject({ outcome: 'complete', confidence: 'sure', recallMs: 4200, accuracy: 1, rating: 3 });
    db.close();
  });

  it('flags weak after struggling twice and clears after two good reviews', async () => {
    const { db } = await import('./db');
    const { rateCard, setLearned } = await import('./actions');
    const s = settings();
    const id = 'aa:211-sources';
    await setLearned(id, true);
    await rateCard(id, 'difficult', s, {}, '2026-11-20');
    await rateCard(id, 'partial', s, {}, '2026-11-21');
    expect((await db.subtopics.get(id))!.weak).toBe(true);
    const lapsed = await rateCard(id, 'incorrect', s, {}, '2026-11-22');
    expect(lapsed.lapses).toBe(1);
    await rateCard(id, 'complete', s, {}, '2026-11-23');
    await rateCard(id, 'easy', s, {}, '2026-11-25');
    expect((await db.subtopics.get(id))!.weak).toBe(false);
    db.close();
  });
});
