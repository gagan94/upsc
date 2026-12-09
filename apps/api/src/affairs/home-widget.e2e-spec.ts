import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { preparationProfiles } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { addArticle, caller, setState, userIdOf } from './affairs-test-helpers';

jest.setTimeout(60000);

describe('affairs home widget and planner', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let call: ReturnType<typeof caller>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    call = caller(app);
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
  });
  afterAll(() => close());
  const now = () => new Date();

  it('returns at most 3 unread articles, ranked by exam use then focus overlap', async () => {
    await call('get', '/affairs/home', 'hw-1');
    const uid = await userIdOf(db, 'hw-1');
    const both1 = await addArticle(db, { examUse: ['prelims', 'mains'], publishedAt: now(), slug: 'prelims-history', title: 'history both' });
    const both2 = await addArticle(db, { examUse: ['prelims', 'mains'], publishedAt: new Date(Date.now() - 1000), slug: 'prelims-polity', title: 'polity both' });
    await addArticle(db, { examUse: ['mains'], publishedAt: new Date(Date.now() - 2000), title: 'single a' });
    await addArticle(db, { examUse: ['mains'], publishedAt: new Date(Date.now() - 3000), title: 'single b' });
    const read = await addArticle(db, { examUse: ['prelims', 'mains'], publishedAt: new Date(Date.now() - 4000) });
    await setState(db, uid, read, { readAt: new Date() });
    const plain = await call('get', '/affairs/home', 'hw-1');
    expect(plain.status).toBe(200);
    expect(plain.body.articles.length).toBeLessThanOrEqual(3);
    expect(plain.body.articles.map((a: { id: string }) => a.id)).not.toContain(read);
    expect(plain.body.articles.slice(0, 2).map((a: { id: string }) => a.id)).toEqual([both1, both2]);
    expect(plain.body.pickedForFocus).toBe(false);
    await db.insert(preparationProfiles).values({ userId: uid, focus: { subjects: ['polity'] } }).onConflictDoUpdate({ target: preparationProfiles.userId, set: { focus: { subjects: ['polity'] } } });
    const focused = await call('get', '/affairs/home', 'hw-1');
    expect(focused.body.articles[0].id).toBe(both2);
    expect(focused.body.pickedForFocus).toBe(true);
  });

  it('add-to-planner creates a current_affairs task, de-duplicates and rejects retracted', async () => {
    const id = await addArticle(db, { title: 'Plan me', readMinutes: 8 });
    const first = await call('post', `/affairs/articles/${id}/add-to-planner`, 'pl-1', { time: '07:30' });
    expect(first.status).toBe(201);
    expect(first.body.task).toMatchObject({ title: 'Read: Plan me', activityType: 'current_affairs', durationMin: 13, linked: { type: 'article', id, href: `/current-affairs/${id}` } });
    expect(first.body.task.scheduledStart).not.toBeNull();
    const again = await call('post', `/affairs/articles/${id}/add-to-planner`, 'pl-1', { time: '07:30' });
    expect(again.status).toBe(200);
    expect(again.body.task.id).toBe(first.body.task.id);
    const backlog = await call('post', `/affairs/articles/${id}/add-to-planner`, 'pl-1', {});
    expect(backlog.status).toBe(201);
    expect(backlog.body.task.scheduledStart).toBeNull();
    const other = await call('post', `/affairs/articles/${id}/add-to-planner`, 'pl-2', { time: '07:30' });
    expect(other.body.task.id).not.toBe(first.body.task.id);
    const gone = await addArticle(db, { status: 'retracted' });
    expect((await call('post', `/affairs/articles/${gone}/add-to-planner`, 'pl-1', {})).status).toBe(404);
    expect((await call('post', `/affairs/articles/${id}/add-to-planner`, 'pl-1', { time: '25:00' })).status).toBe(400);
    expect(await db.select().from(preparationProfiles).where(eq(preparationProfiles.userId, await userIdOf(db, 'pl-1')))).toBeDefined();
  });
});
