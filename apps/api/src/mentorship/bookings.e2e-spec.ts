import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { addDaysISO, dayRange, localDateOf } from '../common/dates';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { availabilityRules, bookings, mentorFeedback, mentorProfiles, mentorReviews } from '../db/schema/mentorship';
import type { SeedContext } from '../seed/run-seed';
import { seedBilling } from '../seed/seed-billing';
import { BookingsService } from './bookings.service';

jest.setTimeout(30000);
const TZ = 'Asia/Kolkata';
const GOAL = 'Review my GS2 answer writing approach';

describe('bookings', () => {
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

  const auth = async (r: request.Test, sub?: string) =>
    sub ? r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`) : r;
  const get = async (path: string, sub?: string) => auth(request(app.getHttpServer()).get(`/api/v1${path}`), sub);
  const post = async (path: string, body: unknown, sub?: string) =>
    auth(request(app.getHttpServer()).post(`/api/v1${path}`).send(body as object), sub);
  const userId = async (sub: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub)))[0].id;
  const makeUser = async (sub: string, name?: string) => {
    await get('/me', sub);
    if (name) await db.update(users).set({ name }).where(eq(users.authSubject, sub));
    return userId(sub);
  };
  const makeMentor = async (sub: string, o: Partial<typeof mentorProfiles.$inferInsert> = {}, name = `Mentor ${sub}`) => {
    const id = await makeUser(sub, name);
    await db.update(users).set({ roles: ['student', 'mentor'] }).where(eq(users.id, id));
    await db.insert(mentorProfiles).values({
      userId: id,
      headline: 'Seed headline',
      bio: 'Seed bio that is long enough.',
      expertiseTags: ['GS1'],
      languages: ['English'],
      approvedAt: new Date(),
      ...o,
    });
    await db.insert(availabilityRules).values(
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ id: newId(), mentorId: id, weekday, startMinute: 0, endMinute: 1440 })),
    );
    return id;
  };
  const dateIn = (days: number) => localDateOf(new Date(Date.now() + days * 86400000), TZ);
  const slotsOf = async (mentorId: string, sub: string, days = 3) => {
    const d = dateIn(days);
    const r = await get(`/mentors/${mentorId}/slots?from=${d}&to=${d}`, sub);
    return r.body.slots as { start: string; end: string }[];
  };
  const book = (sub: string, mentorId: string, start: string, goal = GOAL) => post('/bookings', { mentorId, start, goal }, sub);

  it('requires auth', async () => {
    expect((await get('/bookings')).status).toBe(401);
    expect((await post('/bookings', {})).status).toBe(401);
    expect((await get('/mentor/bookings')).status).toBe(401);
  });

  it('books a listed slot; student and mentor see it; planner task is created', async () => {
    const m = await makeMentor('bk-m1', { headline: 'GS2 coach', isSample: true }, 'Meera Mentor');
    const s = await makeUser('bk-s1', 'Sam Student');
    const slot = (await slotsOf(m, 'bk-s1'))[4];
    const res = await book('bk-s1', m, slot.start);
    expect(res.status).toBe(201);
    const b = res.body.booking;
    expect(b).toEqual({
      id: expect.any(String),
      status: 'confirmed',
      startAt: slot.start,
      endAt: slot.end,
      goal: GOAL,
      mentor: { id: m, name: 'Meera Mentor', headline: 'GS2 coach', isSample: true },
      student: { id: s, name: 'Sam Student' },
      feedbackPublished: false,
      reviewed: false,
      roomOpensAt: new Date(Date.parse(slot.start) - 600000).toISOString(),
    });
    expect(JSON.stringify(res.body)).not.toContain('@example.com');

    const up = (await get('/bookings?status=upcoming', 'bk-s1')).body.bookings;
    expect(up.map((x: any) => x.id)).toEqual([b.id]);
    expect((await get('/bookings?status=history', 'bk-s1')).body.bookings).toEqual([]);
    const mine = (await get('/mentor/bookings?status=upcoming', 'bk-m1')).body.bookings;
    expect(mine.map((x: any) => x.id)).toEqual([b.id]);
    expect(mine[0].goal).toBe(GOAL);
    expect((await get(`/bookings/${b.id}`, 'bk-m1')).status).toBe(200);
    expect((await get(`/bookings/${b.id}`, 'bk-s1')).body.booking.id).toBe(b.id);

    const d = localDateOf(new Date(slot.start), TZ);
    const range = (await get(`/planner/range?from=${addDaysISO(d, -1)}&to=${addDaysISO(d, 1)}`, 'bk-s1')).body.tasks;
    const t = range.find((x: any) => x.linked?.id === b.id);
    expect(t).toMatchObject({
      title: 'Mentor session with Meera Mentor',
      activityType: 'mentor_session',
      durationMin: 30,
      scheduledStart: slot.start,
      linked: { type: 'mentor_session', id: b.id, href: `/mentorship/sessions/${b.id}` },
    });
    // booked time no longer offered
    expect((await slotsOf(m, 'bk-s1')).map((x) => x.start)).not.toContain(slot.start);
  });

  it('two concurrent bookings of the same slot: exactly one wins', async () => {
    const m = await makeMentor('cc-m');
    await makeUser('cc-a');
    await makeUser('cc-b');
    const slot = (await slotsOf(m, 'cc-a'))[6];
    const [r1, r2] = await Promise.all([book('cc-a', m, slot.start), book('cc-b', m, slot.start)]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('slot_taken');
  });

  it('insert-time unique index violation on (mentor_id, start_at) maps to slot_taken', async () => {
    const m = await makeMentor('uv-m');
    const s1 = await makeUser('uv-a');
    const s2 = await makeUser('uv-b');
    const slot = (await slotsOf(m, 'uv-a'))[8];
    const svc = app.get(BookingsService);
    // A zero-length row at the same start passes the overlap pre-check (end > start is false)
    // but still collides on bookings_mentor_start_uq, so this reaches the 23505 mapping that
    // guards the real two-transaction race. insertBooking is private; cast to call it directly.
    await db.insert(bookings).values({
      id: newId(), studentId: s1, mentorId: m, startAt: new Date(slot.start), endAt: new Date(slot.start), goal: GOAL,
    });
    await expect(
      (svc as any).insertBooking(s2, m, new Date(slot.start), new Date(slot.end), GOAL),
    ).rejects.toMatchObject({ status: 409, code: 'slot_taken' });
    // Guard: prove the overlap pre-check alone would not have caught it.
    expect((svc as any).overlaps).toBeDefined();
    expect(await (svc as any).overlaps(db, m, new Date(slot.start), new Date(slot.end))).toBe(false);
  });

  it('rejects off-grid, too-soon, too-far and unknown slots with slot_unavailable', async () => {
    const m = await makeMentor('un-m');
    await makeUser('un-s');
    const base = (await slotsOf(m, 'un-s'))[2];
    const offGrid = new Date(Date.parse(base.start) + 7 * 60000).toISOString();
    const soon = new Date(Date.now() + 3600000).toISOString();
    const far = new Date(Date.now() + 40 * 86400000).toISOString();
    for (const start of [offGrid, soon, far]) {
      const r = await book('un-s', m, start);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('slot_unavailable');
    }
    const hidden = await makeMentor('un-h', { acceptsNew: false });
    expect((await book('un-s', hidden, base.start)).status).toBe(404);
    expect((await book('un-s', newId(), base.start)).status).toBe(404);
    const plain = await makeUser('un-plain');
    expect((await book('un-s', plain, base.start)).status).toBe(404);
  });

  it('validates: own mentor 400, short goal 400, bad body 400', async () => {
    const m = await makeMentor('va-m');
    await makeUser('va-s');
    const slot = (await slotsOf(m, 'va-m'))[3];
    const own = await book('va-m', m, slot.start);
    expect(own.status).toBe(400);
    expect(own.body.error.code).toBe('validation_failed');
    const short = await book('va-s', m, slot.start, 'short');
    expect(short.status).toBe(400);
    expect(short.body.error.code).toBe('validation_failed');
    expect((await book('va-s', m, slot.start, 'x'.repeat(301))).status).toBe(400);
    expect((await post('/bookings', { mentorId: 'nope', start: 'bad', goal: GOAL }, 'va-s')).status).toBe(400);
  });

  it('rejects a slot overlapping an existing booking (mentor changed session length)', async () => {
    const m = await makeMentor('ov-m', { sessionMinutes: 60 });
    const s1 = await makeUser('ov-a');
    await makeUser('ov-b');
    const slots = await slotsOf(m, 'ov-a');
    const first = slots[5];
    expect((await book('ov-a', m, first.start)).status).toBe(201);
    await db.update(mentorProfiles).set({ sessionMinutes: 30 }).where(eq(mentorProfiles.userId, m));
    // 30-min grid: the second half of the booked hour is not offered, and booking it directly is refused.
    const secondHalf = new Date(Date.parse(first.start) + 30 * 60000).toISOString();
    expect((await slotsOf(m, 'ov-b')).map((x) => x.start)).not.toContain(secondHalf);
    const r = await book('ov-b', m, secondHalf);
    expect(r.status).toBe(409);
    void s1;
  });

  it('settles bookings past end + 10 min to completed on read', async () => {
    const m = await makeMentor('st-m');
    const s = await makeUser('st-s', 'Stu Dent');
    const end = new Date(Date.now() - 20 * 60000);
    const mk = async (endAt: Date) => {
      const id = newId();
      await db.insert(bookings).values({
        id, studentId: s, mentorId: m, startAt: new Date(endAt.getTime() - 1800000), endAt, goal: GOAL,
      });
      return id;
    };
    const past = await mk(end);
    const recent = await mk(new Date(Date.now() - 5 * 60000));
    const future = await mk(new Date(Date.now() + 86400000));
    const hist = (await get('/bookings?status=history', 'st-s')).body.bookings;
    expect(hist.map((x: any) => x.id)).toEqual([past]);
    expect(hist[0].status).toBe('completed');
    const up = (await get('/bookings?status=upcoming', 'st-s')).body.bookings;
    expect(up.map((x: any) => x.id)).toEqual([recent, future]);
    // mentor-side read settles too
    const m2 = await makeMentor('st-m2');
    const id2 = newId();
    await db.insert(bookings).values({
      id: id2, studentId: s, mentorId: m2, startAt: new Date(Date.now() - 3 * 3600000), endAt: new Date(Date.now() - 2 * 3600000), goal: GOAL,
    });
    expect((await get('/mentor/bookings?status=history', 'st-m2')).body.bookings.map((x: any) => x.id)).toEqual([id2]);
  });

  it('derives feedbackPublished and reviewed', async () => {
    const m = await makeMentor('fr-m');
    const s = await makeUser('fr-s');
    const id = newId();
    await db.insert(bookings).values({
      id, studentId: s, mentorId: m, startAt: new Date(Date.now() - 5 * 3600000), endAt: new Date(Date.now() - 4 * 3600000), goal: GOAL,
    });
    expect((await get(`/bookings/${id}`, 'fr-s')).body.booking).toMatchObject({ feedbackPublished: false, reviewed: false, status: 'completed' });
    await db.insert(mentorFeedback).values({ bookingId: id, wentWell: 'a', improve: 'b', nextAction: 'c' });
    await db.insert(mentorReviews).values({ bookingId: id, studentId: s, mentorId: m, stars: 5, body: 'great' });
    expect((await get(`/bookings/${id}`, 'fr-s')).body.booking).toMatchObject({ feedbackPublished: true, reviewed: true });
  });

  it('existing booking survives availability replacement and is not offered; privacy and role checks', async () => {
    const m = await makeMentor('pv-m');
    await makeUser('pv-a');
    await makeUser('pv-b');
    const slot = (await slotsOf(m, 'pv-a'))[10];
    const b = (await book('pv-a', m, slot.start)).body.booking;
    const put = await request(app.getHttpServer())
      .put('/api/v1/mentor/availability')
      .set('Authorization', `Bearer ${await signTestToken({ sub: 'pv-m', email: 'pv-m@example.com' })}`)
      .send({ rules: [{ weekday: 0, startMinute: 540, endMinute: 600 }], blocks: [] });
    expect(put.status).toBe(200);
    expect((await get('/bookings?status=upcoming', 'pv-a')).body.bookings.map((x: any) => x.id)).toEqual([b.id]);
    expect((await slotsOf(m, 'pv-b', 3)).map((x) => x.start)).not.toContain(slot.start);
    // other student
    expect((await get(`/bookings/${b.id}`, 'pv-b')).status).toBe(404);
    expect((await get('/bookings?status=upcoming', 'pv-b')).body.bookings).toEqual([]);
    expect((await get('/bookings/not-a-uuid', 'pv-a')).status).toBe(404);
    expect((await get(`/bookings/${newId()}`, 'pv-a')).status).toBe(404);
    // student on mentor routes
    expect((await get('/mentor/bookings?status=upcoming', 'pv-a')).status).toBe(403);
    expect((await get('/bookings?status=bogus', 'pv-a')).status).toBe(400);
    void dayRange;
  });
});
