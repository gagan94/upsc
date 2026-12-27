import { INestApplication } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { activities, lessons, mistakeEntries, modules, planEntitlements, plans, questions, subjects, syllabusNodes, users } from '../db/schema';
import { cardSchedule, cards } from '../db/schema/revision';
import { blockAt, loadLessonForSource } from '../notes/lesson-source';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { recordMistakeCard } from './mistakes';
import { startOfLocalDay } from './time';

jest.setTimeout(60000);

describe('revision cards from a source', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let lessonId: string;
  let subjectNodeId: string;
  let quote: string;

  const call = async (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const uid = async (sub: string) => (await db.select().from(users).where(eq(users.authSubject, sub)))[0].id;
  const saveToNote = async (sub: string, comment?: string) => {
    const r = await call('post', '/notes/from-source', sub, {
      source: { type: 'lesson', activityId: lessonId, blockId: '2', start: 0, end: quote.length, quote },
      target: { newNote: { title: 'My polity note' } },
      section: { newSection: { title: 'Drafting' } },
      ...(comment ? { comment } : {}),
    });
    expect(r.status).toBe(201);
    return r.body as { note: { id: string }; section: { id: string }; source: { id: string } };
  };
  const question = async (over: object = {}) => {
    const id = newId();
    await db.insert(questions).values({
      id,
      format: 'single',
      stem: 'Which body drafted the Constitution?',
      options: [
        { key: 'A', text: 'Constituent Assembly' },
        { key: 'B', text: 'Parliament' },
        { key: 'C', text: 'Supreme Court' },
        { key: 'D', text: 'Planning Commission' },
      ],
      correctOption: 'A',
      explanation: 'The Constituent Assembly framed it.',
      difficulty: 'easy',
      subjectNodeId,
      gsPaper: 'GS2',
      status: 'published',
      ...over,
    });
    return id;
  };

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
    const [l] = await db
      .select({ id: lessons.activityId, node: subjects.syllabusNodeId })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId))
      .where(and(eq(activities.status, 'published'), eq(subjects.slug, 'indian-polity')))
      .orderBy(activities.order)
      .limit(1);
    lessonId = l.id;
    subjectNodeId = l.node;
    quote = blockAt((await loadLessonForSource(db, lessonId))!, '2')!.text;
  });
  afterAll(() => close());

  it('proposes cards for a saved lesson passage without saving anything, with its subject and topic', async () => {
    const n = await saveToNote('fs-1');
    const r = await call('post', '/revision/from-source', 'fs-1', { type: 'note_source', id: n.source.id });
    expect(r.status).toBe(200);
    expect(r.body.source).toMatchObject({ type: 'note_source', text: quote });
    expect(r.body.source.label).toContain('Indian Polity');
    const keys = r.body.drafts.map((d: { key: string }) => d.key);
    expect(keys[0]).toBe(`note_source:${n.source.id}:qa`);
    expect(r.body.drafts[0]).toMatchObject({ type: 'qa', back: quote, existingCardId: null });
    expect(r.body.drafts.some((d: { type: string; front: string }) => d.type === 'cloze' && d.front.includes('_____'))).toBe(true);
    expect((await call('get', '/revision/cards', 'fs-1')).body.cards).toEqual([]);
  });

  it('confirm saves only the chosen drafts, with edits, a start date, and the source behind each card', async () => {
    const n = await saveToNote('fs-2');
    const prop = (await call('post', '/revision/from-source', 'fs-2', { type: 'note_source', id: n.source.id })).body;
    const [qa, cloze] = prop.drafts;
    const r = await call('post', '/revision/cards/confirm', 'fs-2', {
      source: { type: 'note_source', id: n.source.id },
      drafts: [{ key: qa.key, front: 'In my words: who chaired it?', tags: ['polity'] }, { key: cloze.key }],
      startDate: '2099-05-05',
    });
    expect(r.status).toBe(200);
    expect(r.body.existing).toEqual([]);
    const [a, b] = r.body.created;
    expect(a).toMatchObject({ front: 'In my words: who chaired it?', back: quote, type: 'qa', createdBy: 'user', tags: ['polity'], state: 'new' });
    expect(b).toMatchObject({ createdBy: 'rule', type: 'cloze' });
    expect(a.dueAt).toBe('2099-05-04T18:30:00.000Z');
    expect(a.subject).toMatchObject({ title: 'Indian Polity' });
    expect(a.source).toMatchObject({ type: 'note_source', text: quote, ref: { id: n.source.id, parentId: n.note.id } });
    expect((await call('get', '/revision/cards', 'fs-2')).body.total).toBe(2);
  });

  it('confirming the same passage again does not duplicate; proposals mark the card that exists', async () => {
    const n = await saveToNote('fs-3');
    const src = { type: 'note_source', id: n.source.id };
    const [qa] = (await call('post', '/revision/from-source', 'fs-3', src)).body.drafts;
    const first = await call('post', '/revision/cards/confirm', 'fs-3', { source: src, drafts: [{ key: qa.key }] });
    const second = await call('post', '/revision/cards/confirm', 'fs-3', { source: src, drafts: [{ key: qa.key }] });
    expect(second.body.created).toEqual([]);
    expect(second.body.existing.map((c: { id: string }) => c.id)).toEqual([first.body.created[0].id]);
    expect((await call('get', '/revision/cards', 'fs-3')).body.total).toBe(1);
    expect((await call('post', '/revision/from-source', 'fs-3', src)).body.drafts[0].existingCardId).toBe(first.body.created[0].id);
    // deleting the card lets the passage become a card again
    await call('delete', `/revision/cards/${first.body.created[0].id}`, 'fs-3');
    expect((await call('post', '/revision/cards/confirm', 'fs-3', { source: src, drafts: [{ key: qa.key }] })).body.created).toHaveLength(1);
  });

  it('refuses a draft the source does not produce, and an over-long edit', async () => {
    const n = await saveToNote('fs-4');
    const src = { type: 'note_source', id: n.source.id };
    expect((await call('post', '/revision/cards/confirm', 'fs-4', { source: src, drafts: [{ key: 'note_source:other:qa' }] })).body.error.code).toBe(
      'invalid_draft',
    );
    const [qa] = (await call('post', '/revision/from-source', 'fs-4', src)).body.drafts;
    expect((await call('post', '/revision/cards/confirm', 'fs-4', { source: src, drafts: [{ key: qa.key, back: 'x'.repeat(2001) }] })).status).toBe(400);
    expect((await call('post', '/revision/cards/confirm', 'fs-4', { source: src, drafts: [] })).status).toBe(400);
  });

  it('makes cards from a whole note section', async () => {
    const n = await saveToNote('fs-5', 'Ambedkar chaired the Drafting Committee which reviewed and refined the drafts.');
    const r = await call('post', '/revision/from-source', 'fs-5', { type: 'note_section', id: n.section.id });
    expect(r.status).toBe(200);
    expect(r.body.drafts[0]).toMatchObject({ type: 'qa', front: 'Recall: Drafting' });
    expect(r.body.source.label).toBe('My polity note › Drafting');
    const c = await call('post', '/revision/cards/confirm', 'fs-5', {
      source: { type: 'note_section', id: n.section.id },
      drafts: [{ key: r.body.drafts[0].key }],
    });
    expect(c.body.created[0].source.ref).toMatchObject({ id: n.section.id, parentId: n.note.id });
  });

  it('a section with no text cannot make cards', async () => {
    const n = await call('post', '/notes', 'fs-6', { title: 'Empty' });
    const sec = (await call('get', `/notes/${n.body.note.id}`, 'fs-6')).body.note.sections[0].id;
    expect((await call('post', '/revision/from-source', 'fs-6', { type: 'note_section', id: sec })).body.error.code).toBe('empty_source');
  });

  it('makes cards from a lesson paragraph, needs the paragraph, and respects the plan', async () => {
    const r = await call('post', '/revision/from-source', 'fs-7', { type: 'lesson', id: lessonId, blockId: '2' });
    expect(r.status).toBe(200);
    expect(r.body.drafts[0].key).toBe(`lesson:${lessonId}:2:qa`);
    expect(r.body.drafts[0].front).toMatch(/^Recall: /);
    expect((await call('post', '/revision/from-source', 'fs-7', { type: 'lesson', id: lessonId })).status).toBe(400);
    expect((await call('post', '/revision/from-source', 'fs-7', { type: 'lesson', id: lessonId, blockId: '99' })).status).toBe(404);
    const [s] = await db.select().from(subjects).where(eq(subjects.slug, 'indian-polity'));
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(subjects).set({ entitlementKey: 'learn.content.premium' }).where(eq(subjects.id, s.id));
    await db
      .update(planEntitlements)
      .set({ enabled: false })
      .where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    try {
      expect((await call('post', '/revision/from-source', 'fs-7', { type: 'lesson', id: lessonId, blockId: '2' })).status).toBe(402);
    } finally {
      await db.update(subjects).set({ entitlementKey: null }).where(eq(subjects.id, s.id));
      await db
        .update(planEntitlements)
        .set({ enabled: true })
        .where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    }
  });

  it('makes a question card with the answer on the back only, and a draft/unpublished question is not found', async () => {
    const q = await question();
    const r = await call('post', '/revision/from-source', 'fs-8', { type: 'question', id: q });
    expect(r.body.drafts).toHaveLength(1);
    expect(r.body.drafts[0].front).toContain('A. Constituent Assembly');
    expect(r.body.drafts[0].front).not.toContain('The Constituent Assembly framed it.');
    expect(r.body.drafts[0].back).toBe('A. Constituent Assembly\n\nThe Constituent Assembly framed it.');
    const draft = await question({ status: 'draft' });
    expect((await call('post', '/revision/from-source', 'fs-8', { type: 'question', id: draft })).status).toBe(404);
  });

  it("a mistake source must be in the caller's mistake notebook", async () => {
    const q = await question();
    await call('get', '/revision/prefs', 'fs-9');
    expect((await call('post', '/revision/from-source', 'fs-9', { type: 'mistake', id: q })).status).toBe(404);
    await db.insert(mistakeEntries).values({ userId: await uid('fs-9'), questionId: q, reason: 'incorrect' });
    const r = await call('post', '/revision/from-source', 'fs-9', { type: 'mistake', id: q });
    expect(r.body.drafts[0]).toMatchObject({ type: 'mistake', key: `mistake:${q}` });
  });

  it('isolation: nobody else can make cards from my note passage or section, or see the cards', async () => {
    const n = await saveToNote('iso-a');
    const src = { type: 'note_source', id: n.source.id };
    const mine = await call('post', '/revision/cards/confirm', 'iso-a', { source: src, drafts: [{ key: `note_source:${n.source.id}:qa` }] });
    expect((await call('post', '/revision/from-source', 'iso-b', src)).status).toBe(404);
    expect((await call('post', '/revision/from-source', 'iso-b', { type: 'note_section', id: n.section.id })).status).toBe(404);
    expect((await call('post', '/revision/cards/confirm', 'iso-b', { source: src, drafts: [{ key: `note_source:${n.source.id}:qa` }] })).status).toBe(404);
    expect((await call('get', `/revision/cards/${mine.body.created[0].id}`, 'iso-b')).status).toBe(404);
  });

  it("a deleted note's passage can no longer make cards", async () => {
    const n = await saveToNote('fs-10');
    await call('delete', `/notes/${n.note.id}`, 'fs-10');
    expect((await call('post', '/revision/from-source', 'fs-10', { type: 'note_source', id: n.source.id })).status).toBe(404);
  });

  describe('source status', () => {
    const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    const makeCard = async (sub: string, noteSectionText: string) => {
      const n = await call('post', '/notes', sub, { title: 'Status note' });
      const sec = (await call('get', `/notes/${n.body.note.id}`, sub)).body.note.sections[0];
      await call('patch', `/notes/${n.body.note.id}/sections/${sec.id}`, sub, { version: sec.version, doc: doc(noteSectionText) });
      const src = { type: 'note_section', id: sec.id };
      const prop = (await call('post', '/revision/from-source', sub, src)).body;
      const c = await call('post', '/revision/cards/confirm', sub, { source: src, drafts: [{ key: prop.drafts[0].key }] });
      return { noteId: n.body.note.id as string, secId: sec.id as string, cardId: c.body.created[0].id as string };
    };

    it('ok while unchanged; changed after an edit; update brings the card up to date; keep accepts it as it is', async () => {
      const x = await makeCard('st-1', 'Ambedkar chaired the Drafting Committee of the Constituent Assembly.');
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-1')).body).toMatchObject({
        status: 'ok',
        openUrl: `/notes/${x.noteId}?section=${x.secId}`,
        current: null,
      });
      const sec = (await call('get', `/notes/${x.noteId}`, 'st-1')).body.note.sections[0];
      await call('patch', `/notes/${x.noteId}/sections/${x.secId}`, 'st-1', {
        version: sec.version,
        doc: doc('The Drafting Committee had seven members, chaired by Ambedkar.'),
      });
      const changed = (await call('get', `/revision/cards/${x.cardId}/source`, 'st-1')).body;
      expect(changed.status).toBe('changed');
      expect(changed.current.text).toContain('seven members');
      const before = (await call('get', `/revision/cards/${x.cardId}`, 'st-1')).body.card;
      expect(before.back).toContain('Constituent Assembly');
      const upd = await call('post', `/revision/cards/${x.cardId}/refresh-source`, 'st-1', { mode: 'update' });
      expect(upd.body.card.back).toContain('seven members');
      expect(upd.body.card.source.text).toContain('seven members');
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-1')).body.status).toBe('ok');

      // keep: the card's words stay, the banner goes away
      const sec2 = (await call('get', `/notes/${x.noteId}`, 'st-1')).body.note.sections[0];
      await call('patch', `/notes/${x.noteId}/sections/${x.secId}`, 'st-1', {
        version: sec2.version,
        doc: doc('A third version of this passage about the Committee.'),
      });
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-1')).body.status).toBe('changed');
      const kept = await call('post', `/revision/cards/${x.cardId}/refresh-source`, 'st-1', { mode: 'keep' });
      expect(kept.body.card.back).toContain('seven members');
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-1')).body.status).toBe('ok');
    });

    it("an edited card keeps the student's own words on update", async () => {
      const x = await makeCard('st-2', 'Ambedkar chaired the Drafting Committee of the Constituent Assembly.');
      await call('patch', `/revision/cards/${x.cardId}`, 'st-2', { back: 'My own answer' });
      const sec = (await call('get', `/notes/${x.noteId}`, 'st-2')).body.note.sections[0];
      await call('patch', `/notes/${x.noteId}/sections/${x.secId}`, 'st-2', {
        version: sec.version,
        doc: doc('Completely different text about something else entirely.'),
      });
      expect((await call('post', `/revision/cards/${x.cardId}/refresh-source`, 'st-2', { mode: 'update' })).body.card.back).toBe('My own answer');
    });

    it('unavailable when the note is deleted; no source for a manual card; isolation', async () => {
      const x = await makeCard('st-3', 'Ambedkar chaired the Drafting Committee of the Constituent Assembly.');
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-4')).status).toBe(404);
      expect((await call('post', `/revision/cards/${x.cardId}/refresh-source`, 'st-4', { mode: 'keep' })).status).toBe(404);
      await call('delete', `/notes/${x.noteId}`, 'st-3');
      expect((await call('get', `/revision/cards/${x.cardId}/source`, 'st-3')).body).toEqual({ status: 'unavailable', openUrl: null, current: null });
      expect((await call('post', `/revision/cards/${x.cardId}/refresh-source`, 'st-3', { mode: 'update' })).body.error.code).toBe('source_unavailable');
      const manual = (await call('post', '/revision/cards', 'st-3', { front: 'Q', back: 'A' })).body.card.id;
      expect((await call('get', `/revision/cards/${manual}/source`, 'st-3')).body.status).toBe('none');
      expect((await call('post', `/revision/cards/${manual}/refresh-source`, 'st-3', { mode: 'keep' })).body.error.code).toBe('no_source');
    });
  });

  describe('mistake cards', () => {
    const cardOf = async (sub: string, q: string) =>
      (
        await db
          .select()
          .from(cards)
          .where(and(eq(cards.userId, await uid(sub)), eq(cards.sourceKey, `mistake:${q}`)))
      )[0];
    const schedOf = async (id: string) => (await db.select().from(cardSchedule).where(eq(cardSchedule.cardId, id)))[0];
    const tomorrow = () => startOfLocalDay(new Date(), 'Asia/Kolkata', 1).getTime();

    it("a wrong answer makes a mistake card due tomorrow, in the student's subject, with the answer on the back", async () => {
      await call('get', '/revision/prefs', 'm-1');
      const q = await question();
      await recordMistakeCard(db, await uid('m-1'), q, 'incorrect');
      const c = await cardOf('m-1', q);
      expect(c).toMatchObject({ type: 'mistake', state: 'new', subjectNodeId, createdBy: 'rule' });
      expect(c.back).toContain('A. Constituent Assembly');
      expect((await schedOf(c.id)).dueAt.getTime()).toBe(tomorrow());
    });

    it('wrong again sends the card back to the bottom of the ladder; a guess that was right does not disturb it', async () => {
      await call('get', '/revision/prefs', 'm-2');
      const u = await uid('m-2');
      const q = await question();
      await recordMistakeCard(db, u, q, 'incorrect');
      const c = await cardOf('m-2', q);
      await db
        .update(cardSchedule)
        .set({ dueAt: new Date('2099-01-01'), intervalDays: 7, reps: 3 })
        .where(eq(cardSchedule.cardId, c.id));
      await db.update(cards).set({ state: 'review' }).where(eq(cards.id, c.id));
      await recordMistakeCard(db, u, q, 'guessed');
      expect((await schedOf(c.id)).reps).toBe(3);
      await recordMistakeCard(db, u, q, 'incorrect');
      expect(await schedOf(c.id)).toMatchObject({ reps: 0, intervalDays: 0, lapses: 1 });
      expect((await schedOf(c.id)).dueAt.getTime()).toBe(tomorrow());
      expect((await cardOf('m-2', q)).state).toBe('new');
      expect((await db.select().from(cards).where(eq(cards.userId, u))).length).toBe(1);
    });

    it('a suspended mistake card stays suspended when the question is missed again', async () => {
      await call('get', '/revision/prefs', 'm-3');
      const u = await uid('m-3');
      const q = await question();
      await recordMistakeCard(db, u, q, 'incorrect');
      await call('post', `/revision/cards/${(await cardOf('m-3', q)).id}/suspend`, 'm-3');
      await recordMistakeCard(db, u, q, 'incorrect');
      expect((await cardOf('m-3', q)).state).toBe('suspended');
    });

    it('sync adds a card for each unresolved mistake that has none, once', async () => {
      await call('get', '/revision/prefs', 'm-4');
      const u = await uid('m-4');
      const [q1, q2, q3] = [await question(), await question(), await question()];
      await db.insert(mistakeEntries).values([
        { userId: u, questionId: q1, reason: 'incorrect' },
        { userId: u, questionId: q2, reason: 'guessed' },
        { userId: u, questionId: q3, reason: 'incorrect', resolvedAt: new Date() },
      ]);
      const r = await call('post', '/revision/mistakes/sync', 'm-4');
      expect(r.body).toEqual({ created: 2, total: 2 });
      expect((await call('post', '/revision/mistakes/sync', 'm-4')).body).toEqual({ created: 0, total: 2 });
      expect((await call('get', '/revision/cards?type=mistake', 'm-4')).body.total).toBe(2);
    });

    it('a mistake card follows the 1, 3, 7 day ladder in a session', async () => {
      await call('get', '/revision/prefs', 'm-5');
      const u = await uid('m-5');
      const q = await question();
      await recordMistakeCard(db, u, q, 'incorrect');
      const c = await cardOf('m-5', q);
      await db
        .update(cardSchedule)
        .set({ dueAt: new Date(Date.now() - 1000) })
        .where(eq(cardSchedule.cardId, c.id));
      const seen: number[] = [];
      for (let i = 1; i <= 3; i++) {
        const s = (await call('post', '/revision/sessions', 'm-5', { source: 'wrong_questions' })).body.session;
        const a = await call('post', `/revision/sessions/${s.id}/answer`, 'm-5', { cardId: c.id, rating: 'good', clientSeq: i });
        seen.push(a.body.card.intervalDays);
        await db
          .update(cardSchedule)
          .set({ dueAt: new Date(Date.now() - 1000) })
          .where(eq(cardSchedule.cardId, c.id));
      }
      expect(seen).toEqual([1, 3, 7]);
    });
  });
});
