import { startOfLocalDay } from '../revision/time';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { activities, lessons, modules, subjects, syllabusNodes } from '../db/schema';
import { cardSchedule, cards } from '../db/schema/revision';

jest.setTimeout(30000);

describe('learn progress', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  const subjectId = newId();
  const m1 = newId();
  const m2 = newId();
  const a1 = newId();
  const a2 = newId();
  const a3 = newId();
  const draft = newId();

  const call = async (method: 'get' | 'post' | 'put', path: string, sub: string, body?: object) => {
    const token = await signTestToken({ sub, email: `${sub}@example.com` });
    const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    const node = newId();
    await db.insert(syllabusNodes).values({ id: node, parentId: null, path: 'gs2', level: 0, examStage: 'prelims', paper: 'GS2', title: 'GS2', slug: 'gs2', order: 0, status: 'published' });
    await db.insert(subjects).values({ id: subjectId, syllabusNodeId: node, slug: 'polity', title: 'Polity', description: 'd', gsPaper: 'GS2', order: 1, status: 'published' });
    await db.insert(modules).values([
      { id: m1, subjectId, title: 'Making', order: 1, summary: 's', required: true, status: 'published' },
      { id: m2, subjectId, title: 'Rights', order: 2, summary: 's', required: true, status: 'published' },
    ]);
    const act = (id: string, moduleId: string, order: number, title: string, status = 'published') => ({ id, moduleId, type: 'lesson' as const, title, order, required: true, estMinutes: 5, status });
    await db.insert(activities).values([act(a1, m1, 1, 'One'), act(a2, m1, 2, 'Two'), act(a3, m2, 1, 'Three'), act(draft, m1, 3, 'Draft', 'draft')]);
    // Two sections each.
    const body = [
      { type: 'heading', level: 2, text: 'First' },
      { type: 'paragraph', text: 'p' },
      { type: 'heading', level: 2, text: 'Second' },
      { type: 'paragraph', text: 'q' },
    ];
    await db.insert(lessons).values([a1, a2, a3, draft].map((id) => ({ activityId: id, summary: 's', bodyBlocks: body })));
  });
  afterAll(() => close());

  it('401 without a token', async () => {
    await request(app.getHttpServer()).get('/api/v1/learn/progress').expect(401);
  });

  it('a new student has nothing to continue and zero progress', async () => {
    const r = await call('get', '/learn/progress', 'new-1');
    expect(r.status).toBe(200);
    expect(r.body.continue).toBeNull();
    expect(r.body.subjects).toEqual([{ subjectId, completed: 0, started: 0, total: 3 }]);
  });

  it('records sections read, keeping the furthest progress, and offers to continue', async () => {
    const first = await call('put', `/learn/lessons/${a1}/progress`, 's-1', { section: 1 });
    expect(first.body.progress).toEqual({ status: 'in_progress', pct: 33, lastSection: 1 });
    const again = await call('put', `/learn/lessons/${a1}/progress`, 's-1', { section: 1 });
    expect(again.body.progress.pct).toBe(33);
    const back = await call('put', `/learn/lessons/${a1}/progress`, 's-1', { section: 0 });
    expect(back.body.progress).toEqual({ status: 'in_progress', pct: 67, lastSection: 0 });
    const p = await call('get', '/learn/progress', 's-1');
    expect(p.body.continue).toEqual({ lessonId: a1, title: 'One', subject: 'Polity', module: 'Making', pct: 67, section: 0 });
    expect(p.body.subjects[0]).toMatchObject({ completed: 0, started: 1 });
  });

  it('rejects a section the lesson does not have, and an unpublished lesson', async () => {
    expect((await call('put', `/learn/lessons/${a1}/progress`, 's-2', { section: 2 })).status).toBe(400);
    expect((await call('put', `/learn/lessons/${draft}/progress`, 's-2', { section: 0 })).status).toBe(404);
    expect((await call('post', `/learn/lessons/${draft}/complete`, 's-2')).status).toBe(404);
  });

  it('marks a lesson complete once, and reading it again does not undo that', async () => {
    const done = await call('post', `/learn/lessons/${a1}/complete`, 's-3');
    expect(done.status).toBe(201);
    expect(done.body.progress).toMatchObject({ status: 'completed', pct: 100 });
    await call('post', `/learn/lessons/${a1}/complete`, 's-3');
    const read = await call('put', `/learn/lessons/${a1}/progress`, 's-3', { section: 0 });
    expect(read.body.progress.status).toBe('completed');
    const p = await call('get', '/learn/progress', 's-3');
    expect(p.body.subjects[0]).toMatchObject({ completed: 1, started: 1 });
    expect(p.body.continue).toBeNull();
  });

  it('shows status on the subject outline and the lesson, only to its owner', async () => {
    await call('post', `/learn/lessons/${a1}/complete`, 's-4');
    await call('put', `/learn/lessons/${a2}/progress`, 's-4', { section: 0 });
    const mine = await call('get', '/learn/subjects/polity', 's-4');
    expect(mine.body.modules[0].lessons.map((l: { status: string }) => l.status)).toEqual(['completed', 'in_progress']);
    const lesson = await call('get', `/learn/lessons/${a2}`, 's-4');
    expect(lesson.body.lesson.progress).toEqual({ status: 'in_progress', pct: 33, lastSection: 0 });
    const other = await call('get', '/learn/subjects/polity', 's-5');
    expect(other.body.modules[0].lessons.map((l: { status: string }) => l.status)).toEqual(['not_started', 'not_started']);
  });

  it('recaps a module: lessons, revision cards due from each, and the next module', async () => {
    await call('post', `/learn/lessons/${a1}/complete`, 's-6');
    const me = (await call('get', '/me', 's-6')).body;
    const userId: string = me.user?.id ?? me.id;
    const addCard = async (lessonId: string, dueAt: Date, owner = userId) => {
      const id = newId();
      await db.insert(cards).values({ id, userId: owner, type: 'qa', front: 'f', back: 'b', sourceType: 'lesson', sourceRef: { id: lessonId, parentId: lessonId }, createdBy: 'user' });
      await db.insert(cardSchedule).values({ cardId: id, userId: owner, dueAt });
    };
    await addCard(a1, new Date('2020-01-01T00:00:00Z'));
    await addCard(a1, new Date('2099-01-01T00:00:00Z'));
    // Due later today: the Revision page counts it, so the recap does too.
    await addCard(a2, new Date(startOfLocalDay(new Date(), 'Asia/Kolkata', 1).getTime() - 1000));
    const r = await call('get', `/learn/modules/${m1}/recap`, 's-6');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      module: { id: m1, title: 'Making' },
      subject: { slug: 'polity', title: 'Polity', syllabusNodeId: expect.any(String) },
      completed: 1,
      total: 2,
      revision: { cards: 3, due: 2 },
      nextModule: { id: m2, title: 'Rights', firstLessonId: a3 },
    });
    expect(r.body.lessons[0]).toEqual({ id: a1, title: 'One', status: 'completed', pct: 100, cards: 2, due: 1 });
    const other = await call('get', `/learn/modules/${m1}/recap`, 's-7');
    expect(other.body).toMatchObject({ completed: 0, revision: { cards: 0, due: 0 } });
    expect((await call('get', `/learn/modules/${newId()}/recap`, 's-7')).status).toBe(404);
  });
});
