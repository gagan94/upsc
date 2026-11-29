import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { addDaysISO, dayRange, localDateOf } from '../common/dates';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { availabilityRules, bookings, mentorProfiles, mentorReviews } from '../db/schema/mentorship';
import type { SeedContext } from '../seed/run-seed';
import { seedBilling } from '../seed/seed-billing';

jest.setTimeout(30000);
const TZ = 'Asia/Kolkata';

describe('mentor directory, profile and slots', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
    await seedBilling(db, {} as SeedContext);
  });
  afterAll(() => close());

  const get = async (path: string, sub?: string) => {
    let r = request(app.getHttpServer()).get(`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return r;
  };
  const userId = async (sub: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub)))[0].id;
  const makeUser = async (sub: string, name?: string) => {
    await get('/me', sub);
    if (name) await db.update(users).set({ name }).where(eq(users.authSubject, sub));
    return userId(sub);
  };
  const makeMentor = async (
    sub: string,
    o: Partial<typeof mentorProfiles.$inferInsert> = {},
    name = `Mentor ${sub}`,
  ) => {
    const id = await makeUser(sub, name);
    await db.update(users).set({ roles: ['student', 'mentor'] }).where(eq(users.id, id));
    await db.insert(mentorProfiles).values({
      userId: id,
      headline: 'Seed headline',
      bio: 'Seed bio that is long enough.',
      expertiseTags: ['GS1'],
      languages: ['English'],
      approvedAt: new Date(),
      meetingLink: 'https://meet.example.com/secret',
      ...o,
    });
    return id;
  };
  const allDays = async (mentorId: string) =>
    db.insert(availabilityRules).values(
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ id: newId(), mentorId, weekday, startMinute: 0, endMinute: 1440 })),
    );
  const dateIn = (days: number) => localDateOf(new Date(Date.now() + days * 86400000), TZ);
  const review = async (mentorId: string, studentId: string, stars: number, status: 'visible' | 'removed', body = 'ok') => {
    const bookingId = newId();
    await db.insert(bookings).values({
      id: bookingId,
      studentId,
      mentorId,
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() - 86400000 + 1800000),
      goal: 'private goal text',
      status: 'completed',
    });
    await db.insert(mentorReviews).values({ bookingId, studentId, mentorId, stars, body, status });
  };

  it('requires auth', async () => {
    expect((await get('/mentors')).status).toBe(401);
    expect((await get(`/mentors/${newId()}`)).status).toBe(401);
    expect((await get(`/mentors/${newId()}/slots?from=2030-01-01&to=2030-01-02`)).status).toBe(401);
  });

  it('lists only mentors who accept new; filters; null rating', async () => {
    await makeUser('dir-student', 'Plain Student');
    const a = await makeMentor('dir-a', { headline: 'Zebra Ethics coach', expertiseTags: ['Ethics'], languages: ['Hindi'] }, 'Zed Alpha');
    const b = await makeMentor('dir-b', { acceptsNew: false, headline: 'Zebra hidden' }, 'Hidden Beta');
    await makeMentor('dir-c', { headline: 'Other', expertiseTags: ['GS3'] }, 'Cee Gamma');
    const all = (await get('/mentors?limit=100', 'dir-student')).body.mentors;
    const ids = all.map((m: any) => m.id);
    expect(ids).toContain(a);
    expect(ids).not.toContain(b);
    expect(ids).not.toContain(await userId('dir-student'));
    const card = all.find((m: any) => m.id === a);
    expect(card).toEqual({
      id: a,
      name: 'Zed Alpha',
      headline: 'Zebra Ethics coach',
      expertiseTags: ['Ethics'],
      languages: ['Hindi'],
      sessionMinutes: 30,
      ratingAvg: null,
      ratingCount: 0,
      nextSlot: null,
      isSample: false,
    });
    const q = (await get('/mentors?q=zEBRA', 'dir-student')).body.mentors.map((m: any) => m.id);
    expect(q).toEqual([a]);
    expect((await get('/mentors?q=gamma', 'dir-student')).body.mentors).toHaveLength(1);
    expect((await get('/mentors?expertise=Ethics', 'dir-student')).body.mentors.map((m: any) => m.id)).toEqual([a]);
    expect((await get('/mentors?language=Hindi', 'dir-student')).body.mentors.map((m: any) => m.id)).toEqual([a]);
    expect((await get('/mentors?language=French', 'dir-student')).body.mentors).toEqual([]);
  });

  it('paginates with a cursor', async () => {
    await makeUser('pg-student');
    for (const s of ['pg-1', 'pg-2', 'pg-3']) await makeMentor(s, { headline: 'Paginate me please' });
    const p1 = (await get('/mentors?q=paginate&limit=2', 'pg-student')).body;
    expect(p1.mentors).toHaveLength(2);
    expect(p1.nextCursor).toEqual(expect.any(String));
    const p2 = (await get(`/mentors?q=paginate&limit=2&cursor=${p1.nextCursor}`, 'pg-student')).body;
    expect(p2.mentors).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
  });

  it('rating aggregates visible reviews only; profile never leaks private data', async () => {
    const m = await makeMentor('rv-m', { bio: 'A bio long enough for tests.' }, 'Rita Mentor');
    const s1 = await makeUser('rv-s1', 'Anita Kumari Singh');
    const s2 = await makeUser('rv-s2', 'Bala');
    const s3 = await makeUser('rv-s3', 'Chandra Removed');
    await review(m, s1, 5, 'visible', 'Great');
    await review(m, s2, 4, 'visible', 'Good');
    await review(m, s2, 1, 'removed', 'Awful');
    await review(m, s3, 1, 'removed', 'Awful removed');
    const list = (await get('/mentors?q=rita', 'rv-s1')).body.mentors[0];
    expect(list.ratingAvg).toBe(4.5);
    expect(list.ratingCount).toBe(2);
    const res = await get(`/mentors/${m}`, 'rv-s1');
    expect(res.status).toBe(200);
    const mentor = res.body.mentor;
    expect(mentor.bio).toBe('A bio long enough for tests.');
    expect(mentor.reviews).toHaveLength(2);
    expect(mentor.reviews.map((r: any) => r.studentFirstName).sort()).toEqual(['Anita', 'Bala']);
    expect(mentor.reviews[0]).toEqual({
      stars: expect.any(Number),
      body: expect.any(String),
      createdAt: expect.any(String),
      studentFirstName: expect.any(String),
    });
    const json = JSON.stringify(res.body).toLowerCase();
    for (const bad of ['meetinglink', 'meet.example.com', 'email', '@example.com', 'goal', 'private goal', 'feedback', 'awful']) {
      expect(json).not.toContain(bad);
    }
    const slotsJson = JSON.stringify((await get(`/mentors/${m}/slots?from=${dateIn(2)}&to=${dateIn(3)}`, 'rv-s1')).body).toLowerCase();
    expect(slotsJson).not.toContain('meet');
  });

  it('profile 404 for unknown or non-mentor; hidden mentor viewable', async () => {
    const stu = await makeUser('pr-stu');
    expect((await get(`/mentors/${newId()}`, 'pr-stu')).status).toBe(404);
    expect((await get(`/mentors/${stu}`, 'pr-stu')).status).toBe(404);
    expect((await get(`/mentors/${stu}/slots?from=${dateIn(2)}&to=${dateIn(3)}`, 'pr-stu')).status).toBe(404);
    const h = await makeMentor('pr-hidden', { acceptsNew: false });
    await allDays(h);
    expect((await get(`/mentors/${h}`, 'pr-stu')).status).toBe(200);
    const sl = await get(`/mentors/${h}/slots?from=${dateIn(2)}&to=${dateIn(3)}`, 'pr-stu');
    expect(sl.body.slots).toEqual([]);
  });

  it('slots: none without rules, exclude bookings, include late slot on the to date, range checks', async () => {
    await makeUser('sl-stu');
    const none = await makeMentor('sl-none');
    const r0 = await get(`/mentors/${none}/slots?from=${dateIn(2)}&to=${dateIn(3)}`, 'sl-stu');
    expect(r0.status).toBe(200);
    expect(r0.body).toEqual({ slots: [], timezone: TZ });

    const m = await makeMentor('sl-m');
    await allDays(m);
    const day = dateIn(3);
    const r1 = await get(`/mentors/${m}/slots?from=${day}&to=${day}`, 'sl-stu');
    expect(r1.body.slots).toHaveLength(48);
    const last = r1.body.slots[47];
    expect(new Date(last.end).getTime()).toBe(dayRange(day, TZ).end.getTime());

    const stuId = await userId('sl-stu');
    const booked = r1.body.slots[10];
    await db.insert(bookings).values({
      id: newId(),
      studentId: stuId,
      mentorId: m,
      startAt: new Date(booked.start),
      endAt: new Date(booked.end),
      goal: 'g',
    });
    const r2 = await get(`/mentors/${m}/slots?from=${day}&to=${day}`, 'sl-stu');
    expect(r2.body.slots).toHaveLength(47);
    expect(r2.body.slots.map((s: any) => s.start)).not.toContain(booked.start);

    expect((await get(`/mentors/${m}/slots?from=${dateIn(1)}&to=${addDaysISO(dateIn(1), 14)}`, 'sl-stu')).status).toBe(400);
    expect((await get(`/mentors/${m}/slots?from=${dateIn(1)}&to=${addDaysISO(dateIn(1), 13)}`, 'sl-stu')).status).toBe(200);
    expect((await get(`/mentors/${m}/slots?from=${dateIn(3)}&to=${dateIn(2)}`, 'sl-stu')).body.error.code).toBe('validation_failed');
    expect((await get(`/mentors/${m}/slots?from=bad&to=${dateIn(2)}`, 'sl-stu')).status).toBe(400);
    expect((await get(`/mentors/${m}/slots`, 'sl-stu')).status).toBe(400);
  });

  it('directory card shows the next slot', async () => {
    await makeUser('ns-stu');
    const m = await makeMentor('ns-m', { headline: 'Nextslot headline' });
    await allDays(m);
    const card = (await get('/mentors?q=nextslot', 'ns-stu')).body.mentors[0];
    expect(new Date(card.nextSlot).getTime()).toBeGreaterThanOrEqual(Date.now() + 12 * 3600000);
  });
});
