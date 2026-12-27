import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { reindexLesson } from '../catalog/lesson-index';
import { activities, lessons, modules, questions, subjects, syllabusNodes, userNotes, users } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { seedQuestions } from '../seed/seed-questions';

jest.setTimeout(60000);

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('search api', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let lessonId: string;
  let questionId: string;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
    const ctx = {} as SeedContext;
    await seedBilling(db, ctx);
    await seedCatalog(db, ctx);
    await seedQuestions(db, ctx);
    // plant one unique word in a published lesson summary and a published question stem
    const [lesson] = await db
      .select({ id: lessons.activityId })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .where(eq(activities.status, 'published'))
      .limit(1);
    lessonId = lesson.id;
    await db.update(lessons).set({ summary: 'The quokka doctrine explained simply' }).where(eq(lessons.activityId, lessonId));
    await reindexLesson(db, lessonId);
    const [q] = await db.select({ id: questions.id }).from(questions).where(eq(questions.status, 'published')).limit(1);
    questionId = q.id;
    await db.update(questions).set({ stem: 'Which animal is the quokka of Rottnest Island?' }).where(eq(questions.id, questionId));
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'patch' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const note = async (sub: string, title: string, text: string) => {
    const r = await call('post', '/notes', sub, { title, doc: doc(text) });
    expect(r.status).toBe(201);
    return r.body.note.id as string;
  };

  it('401 when unauthenticated', async () => {
    expect((await call('get', '/search?q=ab')).status).toBe(401);
    expect((await call('get', '/search/recent')).status).toBe(401);
  });

  it('finds a note, a lesson and a question for one shared word, with hrefs and counts', async () => {
    const noteId = await note('s-1', 'My quokka note', 'quokka facts for revision');
    const r = await call('get', '/search?q=quokka', 's-1');
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({ notes: 1, lessons: 1, questions: 1 });
    const by = Object.fromEntries((r.body.results as { type: string; id: string; href: string; context: string; snippet: string }[]).map((x) => [x.type, x]));
    expect(by.note.id).toBe(noteId);
    expect(by.note.href).toMatch(new RegExp(`^/notes/${noteId}(\\?section=[0-9a-f-]+&unit=[0-9a-f-]+)?$`));
    expect(by.note.context).toBe('Note · Unfiled');
    expect(by.lesson).toMatchObject({ id: lessonId, href: `/learn/lessons/${lessonId}` });
    expect(by.lesson.context).toMatch(/^Lesson · /);
    expect(by.question).toMatchObject({ id: questionId, href: '/prelims', isSample: true, context: 'Question · Sample question' });
    expect(r.body.suggestions).toEqual([]);
    expect(by.note.snippet).toContain('<<quokka>>');
  });

  it("never returns another user's notes, and trashed notes are not found", async () => {
    await note('s-a', 'Private', 'a secret narwhal sighting');
    expect((await call('get', '/search?q=narwhal', 's-b')).body.counts.notes).toBe(0);
    expect((await call('get', '/search?q=narwhal', 's-b')).body.results).toEqual([]);
    const own = await call('get', '/search?q=narwhal&type=notes', 's-a');
    expect(own.body.results).toHaveLength(1);
    await call('delete', `/notes/${own.body.results[0].id}`, 's-a');
    expect((await call('get', '/search?q=narwhal', 's-a')).body.counts.notes).toBe(0);
  });

  it('question results carry no answer, options or explanation', async () => {
    const r = await call('get', '/search?q=quokka&type=questions', 's-2');
    expect(r.body.results).toHaveLength(1);
    const json = JSON.stringify(r.body);
    for (const key of ['correctOption', 'correct_option', 'explanation', 'optionReasoning', 'misconception', 'options']) {
      expect(json).not.toContain(`"${key}"`);
    }
  });

  it('an unpublished question is not found', async () => {
    await db.update(questions).set({ status: 'draft' }).where(eq(questions.id, questionId));
    try {
      expect((await call('get', '/search?q=quokka&type=questions', 's-2')).body.results).toEqual([]);
    } finally {
      await db.update(questions).set({ status: 'published' }).where(eq(questions.id, questionId));
    }
  });

  it('paginates one type disjointly', async () => {
    for (const i of [1, 2, 3]) await note('s-3', `Page note ${i}`, 'pangolin scales study');
    const p1 = await call('get', '/search?q=pangolin&type=notes&limit=2', 's-3');
    expect(p1.body.results).toHaveLength(2);
    expect(p1.body.nextCursor).toBe('2');
    const p2 = await call('get', '/search?q=pangolin&type=notes&limit=2&cursor=2', 's-3');
    expect(p2.body.results).toHaveLength(1);
    expect(p2.body.nextCursor).toBeNull();
    const ids = [...p1.body.results, ...p2.body.results].map((x: { id: string }) => x.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('finds a note by title only and by body only', async () => {
    const t = await note('s-4', 'Mongoose title', 'unrelated text');
    const b = await note('s-4', 'Plain title', 'a platypus lives here');
    expect((await call('get', '/search?q=mongoose&type=notes', 's-4')).body.results[0].id).toBe(t);
    expect((await call('get', '/search?q=platypus&type=notes', 's-4')).body.results[0].id).toBe(b);
  });

  it('validates the query length', async () => {
    expect((await call('get', '/search?q=a', 's-5')).status).toBe(400);
    expect((await call('get', `/search?q=${'a'.repeat(101)}`, 's-5')).status).toBe(400);
    expect((await call('get', '/search', 's-5')).status).toBe(400);
    expect((await call('get', '/search?q=ab&type=forum', 's-5')).status).toBe(400);
  });

  it('keeps 10 recent searches, dedupes, and clears them', async () => {
    for (let i = 0; i < 12; i++) await note('s-6', `Topic ${i}`, `uniqueword${i}x content`);
    for (let i = 0; i < 12; i++) await call('get', `/search?q=uniqueword${i}x`, 's-6');
    await call('get', '/search?q=UNIQUEWORD5X', 's-6');
    const recent = (await call('get', '/search/recent', 's-6')).body.recent as string[];
    expect(recent).toHaveLength(10);
    expect(recent[0]).toBe('uniqueword5x');
    expect(new Set(recent).size).toBe(10);
    expect((await call('delete', '/search/recent', 's-6')).status).toBe(204);
    expect((await call('get', '/search/recent', 's-6')).body.recent).toEqual([]);
    // recent searches are per user
    expect((await call('get', '/search/recent', 's-1')).body.recent).toContain('quokka');
  });

  it('an empty result is a 200 with suggestions', async () => {
    const r = await call('get', '/search?q=zzzznomatch', 's-7');
    expect(r.status).toBe(200);
    expect(r.body.results).toEqual([]);
    expect(r.body.suggestions.length).toBeGreaterThan(0);
    expect(r.body.suggestions.length).toBeLessThanOrEqual(3);
    expect((await call('get', '/search/recent', 's-7')).body.recent).toEqual([]);
  });

  describe('word search with breadcrumbs', () => {
    let topic: { id: string; title: string };
    let subject: { id: string; title: string };
    const sections = async (sub: string, noteId: string) =>
      (await call('get', `/notes/${noteId}`, sub)).body.note.sections as { id: string; version: number; title: string }[];
    const write = async (sub: string, noteId: string, sectionId: string, version: number, text: string, extra: object = {}) => {
      const r = await call('patch', `/notes/${noteId}/sections/${sectionId}`, sub, { version, doc: doc(text), ...extra });
      expect(r.status).toBe(200);
    };

    beforeAll(async () => {
      [topic] = await db.select({ id: syllabusNodes.id, title: syllabusNodes.title }).from(syllabusNodes).where(eq(syllabusNodes.level, 5)).limit(1);
    });

    it('finds one word in one section and says where: subject, topic, note and section', async () => {
      const n = await call('post', '/notes', 'w-1', { title: 'Polity revision', syllabusNodeId: topic.id });
      const noteId = n.body.note.id as string;
      subject = n.body.note.subject;
      expect(subject).toBeTruthy();
      const [s1] = await sections('w-1', noteId);
      await write('w-1', noteId, s1.id, s1.version, 'Judicial review lets courts strike down laws');
      const added = (await call('post', `/notes/${noteId}/sections`, 'w-1', { title: 'Basic structure' })).body.section;
      await write('w-1', noteId, added.id, added.version, 'Kesavananda Bharati case laid down the doctrine');
      const r = await call('get', '/search?q=kesavananda&type=notes', 'w-1');
      expect(r.body.results).toHaveLength(1);
      const hit = r.body.results[0].hits[0];
      expect(hit.snippet).toContain('<<Kesavananda>>');
      expect(hit.href).toBe(`/notes/${noteId}?section=${added.id}&unit=${hit.id}`);
      expect(hit.breadcrumb).toMatchObject({
        subject: { id: subject.id },
        topic: { id: topic.id, title: topic.title },
        note: { id: noteId, title: 'Polity revision' },
        section: { id: added.id, title: 'Basic structure' },
        lesson: null,
      });
    });

    it('matches word starts, stems and phrases but not the inside of a word', async () => {
      const ids = async (q: string) =>
        ((await call('get', `/search?q=${encodeURIComponent(q)}&type=notes`, 'w-1')).body.results as { title: string }[]).map((r) => r.title);
      expect(await ids('kesav')).toEqual(['Polity revision']);
      expect(await ids('courts')).toEqual(['Polity revision']);
      expect(await ids('court')).toEqual(['Polity revision']);
      expect(await ids('"judicial review"')).toEqual(['Polity revision']);
      expect(await ids('"review judicial"')).toEqual([]);
      expect(await ids('review laws')).toEqual(['Polity revision']);
      expect(await ids('review zebra')).toEqual([]);
      expect(await ids('sav')).toEqual([]);
    });

    it('shows a saved excerpt hit with its lesson, lesson section and topic', async () => {
      const noteId = (await call('get', '/notes?q=kesavananda', 'w-1')).body.notes[0].id as string;
      const [s1] = await sections('w-1', noteId);
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.authSubject, 'w-1'));
      const { noteSources } = await import('../db/schema/notes');
      const { reindexSection } = await import('../notes/search-indexer');
      const { newId } = await import('../db/ids');
      await db.insert(noteSources).values({
        id: newId(),
        userId: u.id,
        noteId,
        sectionId: s1.id,
        sourceType: 'lesson',
        sourceId: lessonId,
        anchor: { blockId: '1', start: 0, end: 5 },
        quote: 'The Preamble secures justice liberty equality fraternity',
        quoteHash: 'q1',
        sourceTextHash: 't1',
        lessonTitle: 'Making of the Constitution',
        subjectNodeId: subject.id,
        subjectTitle: subject.title,
        topicNodeId: topic.id,
        topicTitle: topic.title,
        lessonSectionIndex: 1,
        lessonSectionHeading: 'Preamble',
      });
      await reindexSection(db, s1.id);
      const r = await call('get', '/search?q=fraternity&type=notes', 'w-1');
      expect(r.body.results[0].hits[0]).toMatchObject({
        kind: 'excerpt',
        breadcrumb: {
          subject: { id: subject.id },
          topic: { id: topic.id },
          lesson: { id: lessonId, title: 'Making of the Constitution', sectionHeading: 'Preamble', sectionIndex: 1 },
        },
      });
    });

    it('groups hits by note (max 3 each) and ranks the note with the better match first', async () => {
      const a = (await call('post', '/notes', 'w-2', { title: 'Many mentions', doc: doc('lemur one') })).body.note;
      for (const i of [2, 3, 4, 5]) {
        const s = (await call('post', `/notes/${a.id}/sections`, 'w-2', {})).body.section;
        await write('w-2', a.id, s.id, s.version, `lemur number ${i}`);
      }
      await call('post', '/notes', 'w-2', { title: 'One mention', doc: doc('lemur') });
      const r = await call('get', '/search?q=lemur&type=notes', 'w-2');
      expect(r.body.counts.notes).toBe(2);
      expect(r.body.results).toHaveLength(2);
      for (const x of r.body.results) expect(x.hits.length).toBeLessThanOrEqual(3);
      expect(r.body.results.find((x: { title: string }) => x.title === 'Many mentions').hits).toHaveLength(3);
    });

    it('filters by subject and topic, and reports per-subject counts', async () => {
      const r = await call('get', '/search?q=kesavananda', 'w-1');
      expect(r.body.subjects).toEqual([{ id: subject.id, title: subject.title, notes: 1, lessons: r.body.counts.lessons, count: 1 + r.body.counts.lessons }]);
      const by = await call('get', `/search?q=kesavananda&subject=${subject.id}&type=notes`, 'w-1');
      expect(by.body.results).toHaveLength(1);
      const byTopic = await call('get', `/search?q=kesavananda&topic=${topic.id}&type=notes`, 'w-1');
      expect(byTopic.body.results).toHaveLength(1);
      const other = '00000000-0000-4000-8000-000000000000';
      const none = await call('get', `/search?q=kesavananda&topic=${other}`, 'w-1');
      expect(none.body.counts).toEqual({ notes: 0, lessons: 0, questions: 0 });
      expect(none.body.results).toEqual([]);
      // the chips stay visible while a subject is chosen
      expect(none.body.subjects).toHaveLength(1);
      // a bad id is a 400
      expect((await call('get', '/search?q=kesavananda&subject=nope', 'w-1')).status).toBe(400);
    });

    it('finds lesson text by section, and the body of a locked lesson never appears', async () => {
      const [free] = await db
        .select({ id: lessons.activityId })
        .from(lessons)
        .innerJoin(activities, eq(activities.id, lessons.activityId))
        .innerJoin(modules, eq(modules.id, activities.moduleId))
        .innerJoin(subjects, eq(subjects.id, modules.subjectId))
        .where(eq(activities.status, 'published'))
        .limit(1);
      await db
        .update(lessons)
        .set({
          summary: 'Summary',
          bodyBlocks: [
            { type: 'heading', level: 2, text: 'Vestigial organs' },
            { type: 'paragraph', text: 'The appendix is a vestigial structure in humans' },
          ],
        })
        .where(eq(lessons.activityId, free.id));
      await reindexLesson(db, free.id);
      const r = await call('get', '/search?q=appendix&type=lessons', 'w-3');
      const subjectRow = (
        await db
          .select({ key: subjects.entitlementKey })
          .from(subjects)
          .innerJoin(modules, eq(modules.subjectId, subjects.id))
          .innerJoin(activities, eq(activities.moduleId, modules.id))
          .where(eq(activities.id, free.id))
      )[0];
      if (subjectRow.key == null) {
        expect(r.body.results[0].hits[0].breadcrumb.lesson).toMatchObject({ id: free.id, sectionHeading: 'Vestigial organs', sectionIndex: 0 });
        expect(r.body.results[0].hits[0].breadcrumb.subject).toBeTruthy();
      } else {
        expect(r.body.results).toEqual([]);
      }
      // headings of a locked lesson stay searchable, body text does not: force the lock and check
      await db
        .update(subjects)
        .set({ entitlementKey: 'subject.locked' })
        .where(
          eq(
            subjects.id,
            (
              await db
                .select({ id: modules.subjectId })
                .from(modules)
                .innerJoin(activities, eq(activities.moduleId, modules.id))
                .where(eq(activities.id, free.id))
            )[0].id,
          ),
        );
      expect((await call('get', '/search?q=appendix&type=lessons', 'w-3')).body.results).toEqual([]);
      const heading = await call('get', '/search?q=vestigial&type=lessons', 'w-3');
      expect(heading.body.results[0].locked).toBe(true);
      expect(heading.body.results[0].hits.every((h: { snippet: string }) => !h.snippet.includes('appendix'))).toBe(true);
    });

    it('is safe against odd input and still isolates users', async () => {
      for (const q of ["x'; drop table notes.notes; --", '"""', '& | !', '(((', 'a:*b', '\\']) {
        const r = await call('get', `/search?q=${encodeURIComponent(q)}`, 'w-4');
        expect([200, 400]).toContain(r.status);
      }
      expect((await call('get', '/search?q=kesavananda', 'w-4')).body.results).toEqual([]);
      expect((await db.select().from(userNotes)).length).toBeGreaterThan(0);
    });
  });
});
