import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { activities, lessons, modules, subjects, syllabusNodes } from '../db/schema';

jest.setTimeout(30000);

describe('GET /learn/subjects', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let nodeId: string;
  let pubId: string;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
    nodeId = newId();
    await db.insert(syllabusNodes).values({
      id: nodeId, parentId: null, path: 'gs1', level: 0, examStage: 'prelims', paper: 'GS1',
      title: 'GS1', slug: 'gs1', order: 0, status: 'published',
    });
    pubId = newId();
    const draftId = newId();
    await db.insert(subjects).values([
      { id: pubId, syllabusNodeId: nodeId, slug: 'polity', title: 'Polity', description: 'd', gsPaper: 'GS2', order: 1, status: 'published' },
      { id: draftId, syllabusNodeId: nodeId, slug: 'hidden', title: 'Hidden', description: 'd', gsPaper: 'GS1', order: 0, status: 'draft' },
    ]);
    const m1 = newId();
    const m2 = newId();
    const mDraft = newId();
    await db.insert(modules).values([
      { id: m1, subjectId: pubId, title: 'M1', order: 1, summary: 's', required: true, status: 'published' },
      { id: m2, subjectId: pubId, title: 'M2', order: 2, summary: 's', required: true, status: 'published' },
      { id: mDraft, subjectId: pubId, title: 'M3', order: 3, summary: 's', required: true, status: 'draft' },
    ]);
    const mk = (moduleId: string, order: number, type: 'lesson' | 'quiz', status = 'published') =>
      ({ id: newId(), moduleId, type, title: `A${order}`, order, required: true, estMinutes: 5, status });
    const acts = [
      mk(m1, 1, 'lesson'), mk(m1, 2, 'lesson'), mk(m2, 1, 'lesson'), mk(m2, 2, 'quiz'),
      mk(mDraft, 1, 'lesson'),
    ];
    await db.insert(activities).values(acts);
    const lessonActs = [acts[0], acts[1], acts[2], acts[4]];
    await db.insert(lessons).values(
      lessonActs.map((a) => ({ activityId: a.id, summary: 's', bodyBlocks: [{ type: 'p', text: 'secret' }] })),
    );
  });
  afterAll(() => close());

  it('401 without a token', async () => {
    await request(app.getHttpServer()).get('/api/v1/learn/subjects').expect(401);
  });

  it('returns only published subjects with counts and no lesson content', async () => {
    const token = await signTestToken({ sub: 'cat-1' });
    const res = await request(app.getHttpServer())
      .get('/api/v1/learn/subjects')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.subjects).toHaveLength(1);
    expect(res.body.subjects[0]).toMatchObject({
      id: pubId, slug: 'polity', title: 'Polity', gsPaper: 'GS2', syllabusNodeId: nodeId, moduleCount: 2, lessonCount: 3,
    });
    expect(JSON.stringify(res.body)).not.toContain('bodyBlocks');
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('a subject\'s syllabusNodeId is accepted as a planner task subjectNodeId (the catalog id is not)', async () => {
    const token = await signTestToken({ sub: 'cat-task', email: 'cat-task@example.com' });
    const list = await request(app.getHttpServer()).get('/api/v1/learn/subjects').set('Authorization', `Bearer ${token}`).expect(200);
    const subject = list.body.subjects[0] as { id: string; syllabusNodeId: string };
    const body = { title: 'Read polity', scheduledStart: '2026-11-02T04:00:00.000Z', durationMin: 30, activityType: 'reading' };
    const ok = await request(app.getHttpServer())
      .post('/api/v1/planner/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...body, subjectNodeId: subject.syllabusNodeId });
    expect(ok.status).toBe(201);
    expect(ok.body.task).toMatchObject({ subjectNodeId: subject.syllabusNodeId, subjectTitle: 'GS1' });
    const bad = await request(app.getHttpServer())
      .post('/api/v1/planner/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...body, subjectNodeId: subject.id });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('validation_failed');
  });
});

describe('lesson reader api', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { and, eq } = require('drizzle-orm') as typeof import('drizzle-orm');
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let lessonId: string;
  let slug: string;
  const get = async (path: string, sub = 'reader-1') =>
    request(app.getHttpServer()).get(`/api/v1${path}`).set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    const { seedBilling } = await import('../seed/seed-billing');
    const { seedCatalog } = await import('../seed/seed-catalog');
    await seedBilling(db, {} as never);
    await seedCatalog(db, {} as never);
    const [l] = await db
      .select({ id: lessons.activityId, slug: subjects.slug })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId))
      .where(and(eq(activities.status, 'published'), eq(subjects.slug, 'indian-polity')))
      .orderBy(activities.order)
      .limit(1);
    lessonId = l.id;
    slug = l.slug;
  });
  afterAll(() => close());

  it('401 without a token', async () => {
    await request(app.getHttpServer()).get(`/api/v1/learn/lessons/${lessonId}`).expect(401);
    await request(app.getHttpServer()).get(`/api/v1/learn/subjects/${slug}`).expect(401);
  });

  it('a subject lists its published modules and lessons in order', async () => {
    const r = await get(`/learn/subjects/${slug}`);
    expect(r.status).toBe(200);
    expect(r.body.subject).toMatchObject({ slug, title: 'Indian Polity', locked: false });
    expect(r.body.modules.length).toBeGreaterThan(0);
    expect(r.body.modules[0].lessons[0]).toMatchObject({ id: expect.any(String), title: expect.any(String) });
    expect(JSON.stringify(r.body)).not.toContain('bodyBlocks');
  });

  it('404 for an unknown or malformed subject', async () => {
    expect((await get('/learn/subjects/nope')).status).toBe(404);
    expect((await get('/learn/subjects/NOT%20A%20SLUG')).status).toBe(400);
  });

  it('a lesson comes with indexed blocks, its sections, topic and neighbours', async () => {
    const r = await get(`/learn/lessons/${lessonId}`);
    expect(r.status).toBe(200);
    const l = r.body.lesson;
    expect(l.blocks[0]).toMatchObject({ type: 'heading', index: 0 });
    expect(l.blocks.map((b: { index: number }) => b.index)).toEqual(l.blocks.map((_: unknown, i: number) => i));
    expect(l.sections[0]).toMatchObject({ index: 0, heading: expect.any(String) });
    expect(l.topic).toMatchObject({ id: expect.any(String), title: expect.any(String) });
    expect(l.subject.title).toBe('Indian Polity');
    expect(l.previous).toBeNull();
    expect(l.next).toMatchObject({ id: expect.any(String) });
  });

  it('404 for an unknown lesson, 400 for a bad id', async () => {
    expect((await get('/learn/lessons/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await get('/learn/lessons/abc')).status).toBe(400);
  });

  it('402 for a lesson in a subject that needs a plan the user lacks, and the subject shows as locked', async () => {
    const [s] = await db.select().from(subjects).where(eq(subjects.slug, slug));
    const { planEntitlements, plans } = await import('../db/schema');
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(subjects).set({ entitlementKey: 'learn.content.premium' }).where(eq(subjects.id, s.id));
    await db.update(planEntitlements).set({ enabled: false }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    try {
      const r = await get(`/learn/lessons/${lessonId}`);
      expect(r.status).toBe(402);
      expect(JSON.stringify(r.body)).not.toContain('Constituent');
      expect((await get(`/learn/subjects/${slug}`)).body.subject.locked).toBe(true);
    } finally {
      await db.update(subjects).set({ entitlementKey: null }).where(eq(subjects.id, s.id));
      await db.update(planEntitlements).set({ enabled: true }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    }
  });
});
