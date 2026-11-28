import { INestApplication } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { users } from '../db/schema';
import { bookings, mentorApplications, mentorFeedback, mentorProfiles, mentorReviews } from '../db/schema/mentorship';
import { FakeAuthAdmin } from './auth-admin';
import { runSeed } from './run-seed';
import { seedMentorship } from './seed-mentorship';

jest.setTimeout(60000);

describe('seedMentorship', () => {
  let app: INestApplication;
  let db: Awaited<ReturnType<typeof createTestApp>>['db'];
  let close: () => Promise<void>;
  const authAdmin = new FakeAuthAdmin();
  const NOW = new Date('2026-10-30T06:00:00Z');
  const opts = { demoPassword: 'test-password-1', authAdmin, now: NOW };
  const idOf = async (email: string) => (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0].id;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
  });
  afterAll(() => close());

  it('seeds mentors, bookings and reviews idempotently', async () => {
    const first = await runSeed(db, opts);
    expect(first).toMatchObject({ mentors: 3, bookings: 5, reviews: 3 });
    const rowCounts = async () => [
      (await db.select().from(bookings)).length,
      (await db.select().from(mentorReviews)).length,
      (await db.select().from(mentorFeedback)).length,
      (await db.select().from(mentorProfiles)).length,
      (await db.select().from(mentorApplications)).length,
    ];
    const before = await rowCounts();
    expect(await runSeed(db, opts)).toEqual(first);
    expect(await rowCounts()).toEqual(before);
    expect(before).toEqual([5, 3, 3, 3, 1]);
  });

  it('flags every mentor profile as a sample with the demo roles', async () => {
    const ps = await db.select().from(mentorProfiles);
    expect(ps).toHaveLength(3);
    expect(ps.every((p) => p.isSample && /sample profile/i.test(p.bio))).toBe(true);
    const mentors = await db.select().from(users).where(inArray(users.id, ps.map((p) => p.userId)));
    expect(mentors.every((m) => m.roles.includes('mentor') && m.roles.includes('student'))).toBe(true);
  });

  it('seeds one pending application for the applicant and no profile', async () => {
    const apps = await db.select().from(mentorApplications);
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ userId: await idOf('applicant@example.com'), status: 'submitted' });
    expect(await db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, await idOf('applicant@example.com')))).toEqual([]);
  });

  it('keeps one starting-soon booking and moves it when re-seeded later', async () => {
    const soon = async () => {
      const mentor1 = await idOf('mentor1@example.com');
      const student = await idOf('student@example.com');
      return (await db.select().from(bookings).where(eq(bookings.mentorId, mentor1))).filter(
        (b) => b.studentId === student && b.status === 'confirmed',
      );
    };
    let rows = await soon();
    expect(rows).toHaveLength(1);
    expect(rows[0].startAt.getTime()).toBe(NOW.getTime() + 5 * 60_000);
    expect(rows[0].endAt.getTime()).toBe(rows[0].startAt.getTime() + 30 * 60_000);
    const later = new Date(NOW.getTime() + 3 * 3600_000);
    await runSeed(db, { ...opts, now: later });
    rows = await soon();
    expect(rows).toHaveLength(1);
    expect(rows[0].startAt.getTime()).toBe(later.getTime() + 5 * 60_000);
    expect(await db.select().from(bookings)).toHaveLength(5);
  });

  it('leaves mentor3 with a completed booking lacking feedback and review', async () => {
    const m3 = await idOf('mentor3@example.com');
    const [b] = await db.select().from(bookings).where(eq(bookings.mentorId, m3));
    expect(b.status).toBe('completed');
    expect(await db.select().from(mentorFeedback).where(eq(mentorFeedback.bookingId, b.id))).toEqual([]);
    expect(await db.select().from(mentorReviews).where(eq(mentorReviews.bookingId, b.id))).toEqual([]);
  });

  it('exposes ratings for mentors 1 and 2 through GET /mentors', async () => {
    const sub = authAdmin.calls.length ? (await authAdmin.ensureUser({ email: 'student@example.com', password: 'x', name: 'Vinayaka' })).subject : '';
    const token = await signTestToken({ sub, email: 'student@example.com' });
    const res = await request(app.getHttpServer()).get('/api/v1/mentors').set('Authorization', `Bearer ${token}`).expect(200);
    const list = (res.body.mentors ?? res.body) as { name: string; ratingAvg: number | null; ratingCount: number }[];
    const by = Object.fromEntries(list.map((m) => [m.name, m]));
    expect(by['Ananya Sharma']).toMatchObject({ ratingAvg: 4.5, ratingCount: 2 });
    expect(by['Rahul Menon']).toMatchObject({ ratingAvg: 5, ratingCount: 1 });
    expect(by['Meera Iyer'].ratingAvg).toBeNull();
  });

  it('refuses to run without the seeded users', async () => {
    const t = await createTestApp();
    try {
      await expect(seedMentorship(t.db, { demoPassword: 'x', authAdmin })).rejects.toThrow(/seed-identity/);
    } finally {
      await t.close();
    }
  });
});
