import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { activities, lessons, questions } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { seedQuestions } from '../seed/seed-questions';
import { addArticle } from '../affairs/affairs-test-helpers';
import { articles } from '../db/schema';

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
    const [lesson] = await db.select({ id: lessons.activityId }).from(lessons).innerJoin(activities, eq(activities.id, lessons.activityId)).where(eq(activities.status, 'published')).limit(1);
    lessonId = lesson.id;
    await db.update(lessons).set({ summary: 'The quokka doctrine explained simply' }).where(eq(lessons.activityId, lessonId));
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
    expect(r.body.counts).toEqual({ news: 0, notes: 1, lessons: 1, questions: 1 });
    const by = Object.fromEntries((r.body.results as { type: string; context: string; snippet: string }[]).map((x) => [x.type, x]));
    expect(by.note).toMatchObject({ id: noteId, href: `/notes/${noteId}` });
    expect(by.note.context).toBe('Note · Unfiled');
    expect(by.lesson).toMatchObject({ id: lessonId, href: '/learn' });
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

  it('finds news by title/body, filters by GS paper and date, and hides retracted articles', async () => {
    const hit = await addArticle(db, { title: 'Quokka census begins', summary: 'wildlife', bodyText: 'The quokka count is a survey.', gsPapers: ['GS3'], publishedAt: new Date('2026-02-10T05:00:00Z') });
    const other = await addArticle(db, { title: 'Quokka policy note', gsPapers: ['GS2'], bodyText: 'quokka', publishedAt: new Date('2026-02-20T05:00:00Z') });
    const gone = await addArticle(db, { title: 'Quokka withdrawn', status: 'retracted', bodyText: 'quokka' });
    const all = await call('get', '/search?q=quokka&type=news', 'n-1');
    const ids = (all.body.results as { id: string }[]).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([hit, other]));
    expect(ids).not.toContain(gone);
    expect(all.body.counts.news).toBe(2);
    expect(all.body.results[0]).toMatchObject({ type: 'news', href: expect.stringMatching(/^\/current-affairs\//), isSample: true });
    expect(all.body.results[0].context).toMatch(/^News · /);
    const gs = await call('get', '/search?q=quokka&type=news&gs=GS3', 'n-1');
    expect(gs.body.results.map((r: { id: string }) => r.id)).toEqual([hit]);
    const range = await call('get', '/search?q=quokka&type=news&from=2026-02-15&to=2026-02-28', 'n-1');
    expect(range.body.results.map((r: { id: string }) => r.id)).toEqual([other]);
    expect(await db.select().from(articles)).not.toHaveLength(0);
  });
});
