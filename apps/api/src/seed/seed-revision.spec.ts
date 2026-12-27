import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { users } from '../db/schema';
import { cards } from '../db/schema/revision';
import { FakeAuthAdmin } from './auth-admin';
import { runSeed } from './run-seed';
import { loadRevisionCards, revisionCardIds } from './seed-revision';

jest.setTimeout(60000);

describe('seedRevision', () => {
  let app: INestApplication;
  let db: Awaited<ReturnType<typeof createTestApp>>['db'];
  let close: () => Promise<void>;
  const opts = { demoPassword: 'test-password-1', authAdmin: new FakeAuthAdmin(), now: new Date() };

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
  });
  afterAll(() => close());

  const get = async (path: string) => {
    const [u] = await db.select().from(users).where(eq(users.email, 'student@example.com'));
    const token = await signTestToken({ sub: u.authSubject, email: u.email });
    return request(app.getHttpServer()).get(`/api/v1/revision${path}`).set('Authorization', `Bearer ${token}`);
  };

  it('seeds 30 sample cards, labelled Sample, once, across every state the student can meet', async () => {
    await runSeed(db, opts);
    const again = await runSeed(db, opts);
    expect(again.revisionCards).toBe(30);
    expect(loadRevisionCards()).toHaveLength(30);
    expect(new Set(revisionCardIds()).size).toBe(30);
    const list = (await get('/cards?state=active&limit=100')).body;
    expect(list.total).toBe(30);
    expect(list.cards.every((c: { isSample: boolean }) => c.isSample)).toBe(true);
    expect(new Set(list.cards.map((c: { type: string }) => c.type))).toEqual(new Set(['qa', 'cloze', 'mistake']));
    expect(new Set(list.cards.map((c: { state: string }) => c.state))).toEqual(new Set(['new', 'learning', 'review']));
    const ov = (await get('/overview')).body;
    expect(ov.today.overdue).toBeGreaterThan(0);
    expect(ov.today.toReview).toBeGreaterThan(5);
    expect(ov.scheduled.upcoming).toBeGreaterThan(0);
    expect(ov.mistakes.total).toBe(loadRevisionCards().filter((c) => c.type === 'mistake').length);
    expect(ov.subjects.length).toBeGreaterThanOrEqual(6);
  });

  it('keeps what the student did to a sample card when the seed runs again', async () => {
    const id = revisionCardIds()[1];
    await db.update(cards).set({ state: 'suspended' }).where(eq(cards.id, id));
    await runSeed(db, opts);
    expect((await db.select().from(cards).where(eq(cards.id, id)))[0].state).toBe('suspended');
  });
});
