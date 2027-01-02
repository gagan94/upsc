import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { users } from '../db/schema';
import { lessonProgress } from '../db/schema/learn';
import { FakeAuthAdmin } from './auth-admin';
import { runSeed } from './run-seed';

jest.setTimeout(60000);

describe('seedLearn', () => {
  let app: INestApplication;
  let db: Awaited<ReturnType<typeof createTestApp>>['db'];
  let close: () => Promise<void>;
  const opts = { demoPassword: 'test-password-1', authAdmin: new FakeAuthAdmin(), now: new Date() };

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
  });
  afterAll(() => close());

  it('gives the demo student two finished lessons and one to continue, once', async () => {
    await runSeed(db, opts);
    const again = await runSeed(db, opts);
    expect(again.lessonProgress).toBe(3);
    const [u] = await db.select().from(users).where(eq(users.email, 'student@example.com'));
    const token = await signTestToken({ sub: u.authSubject, email: u.email });
    const res = await request(app.getHttpServer()).get('/api/v1/learn/progress').set('Authorization', `Bearer ${token}`);
    expect(res.body.continue).toMatchObject({ subject: 'Indian Polity', pct: 40 });
    expect(res.body.subjects[0]).toMatchObject({ completed: 2, started: 3 });
  });

  it('leaves the student’s own progress alone when the seed runs again', async () => {
    await db.update(lessonProgress).set({ status: 'completed', progressPct: 100 });
    await runSeed(db, opts);
    expect((await db.select().from(lessonProgress)).every((r) => r.status === 'completed')).toBe(true);
  });
});
