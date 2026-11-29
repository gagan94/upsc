import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { bookings, mentorProfiles, mentorReviews } from '../db/schema/mentorship';

jest.setTimeout(30000);
const MIN = 60_000;

describe('mentor reviews', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'delete', path: string, sub?: string, body?: unknown) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body === undefined ? r : r.send(body as object);
  };
  const makeUser = async (sub: string, roles?: string[], name?: string) => {
    await call('get', '/me', sub);
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub));
    const set: { roles?: string[]; name?: string } = {};
    if (roles) set.roles = roles;
    if (name) set.name = name;
    if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, u.id));
    return u.id;
  };
  const mentorOf = async (tag: string) => {
    const m = await makeUser(`${tag}-m`, ['student', 'mentor']);
    await makeUser(`${tag}-a`, ['student', 'admin']);
    await makeUser(`${tag}-x`);
    await db.insert(mentorProfiles).values({
      userId: m, headline: 'h', bio: 'Seed bio that is long enough.', expertiseTags: ['GS1'],
      languages: ['English'], approvedAt: new Date(),
    });
    return m;
  };
  const book = async (m: string, student: string, startInMin = -120) => {
    const s = await makeUser(student, undefined, 'Asha Verma');
    const start = new Date(Date.now() + startInMin * MIN);
    const id = newId();
    await db.insert(bookings).values({
      id, studentId: s, mentorId: m, startAt: start, endAt: new Date(start.getTime() + 45 * MIN), goal: 'Private goal text',
    });
    return id;
  };
  const review = (id: string, sub: string, b: unknown = { stars: 5, body: 'Great session' }) =>
    call('post', `/bookings/${id}/review`, sub, b);

  it('requires auth', async () => {
    expect((await review(newId(), undefined as never)).status).toBe(401);
    expect((await call('delete', `/admin/mentors/reviews/${newId()}`)).status).toBe(401);
  });

  it('rejects before completion with 409 not_completed', async () => {
    const m = await mentorOf('r1');
    const id = await book(m, 'r1-s', 120);
    const r = await review(id, 'r1-s');
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('not_completed');
  });

  it('creates a review, updates aggregates, hides PII, rejects a second', async () => {
    const m = await mentorOf('r2');
    const b1 = await book(m, 'r2-s1');
    const b2 = await book(m, 'r2-s2');
    const r = await review(b1, 'r2-s1', { stars: 5, body: '  Great session  ' });
    expect(r.status).toBe(201);
    expect(r.body.review.stars).toBe(5);
    expect(r.body.review.body).toBe('Great session');
    expect(typeof r.body.review.createdAt).toBe('string');
    expect((await review(b2, 'r2-s2', { stars: 4, body: 'Good' })).status).toBe(201);
    const again = await review(b1, 'r2-s1');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('already_reviewed');
    const p = await call('get', `/mentors/${m}`, 'r2-x');
    expect(p.body.mentor?.ratingAvg ?? p.body.ratingAvg).toBe(4.5);
    const prof = p.body.mentor ?? p.body;
    expect(prof.ratingCount).toBe(2);
    expect(prof.reviews).toHaveLength(2);
    expect(prof.reviews[0].studentFirstName).toBe('Asha');
    const raw = JSON.stringify(p.body);
    expect(raw).not.toContain('example.com');
    expect(raw).not.toContain('Private goal');
    const bk = await call('get', `/bookings/${b1}`, 'r2-s1');
    expect((bk.body.booking ?? bk.body).reviewed).toBe(true);
  });

  it('validates input', async () => {
    const m = await mentorOf('r3');
    const id = await book(m, 'r3-s');
    for (const b of [
      { stars: 0, body: 'x' }, { stars: 6, body: 'x' }, { stars: 4.5, body: 'x' },
      { stars: 4, body: '   ' }, { stars: 4, body: 'x'.repeat(1001) }, { stars: 4 },
    ]) {
      const r = await review(id, 'r3-s', b);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('validation_failed');
    }
  });

  it('404 for other students, the mentor, unknown and malformed ids', async () => {
    const m = await mentorOf('r4');
    const id = await book(m, 'r4-s');
    expect((await review(id, 'r4-x')).status).toBe(404);
    expect((await review(id, 'r4-m')).status).toBe(404);
    expect((await review(newId(), 'r4-s')).status).toBe(404);
    expect((await review('not-a-uuid', 'r4-s')).status).toBe(404);
  });

  it('race: concurrent reviews yield one 201 and one 409', async () => {
    const m = await mentorOf('r5');
    const id = await book(m, 'r5-s');
    const rs = await Promise.all([review(id, 'r5-s'), review(id, 'r5-s')]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('admin removal drops the review, is idempotent, and blocks re-review', async () => {
    const m = await mentorOf('r6');
    const b1 = await book(m, 'r6-s1');
    const b2 = await book(m, 'r6-s2');
    await review(b1, 'r6-s1', { stars: 5, body: 'Spam' });
    await review(b2, 'r6-s2', { stars: 3, body: 'Fine' });
    expect((await call('delete', `/admin/mentors/reviews/${b1}`, 'r6-s1')).status).toBe(403);
    const d = await call('delete', `/admin/mentors/reviews/${b1}`, 'r6-a');
    expect(d.status).toBe(204);
    const [row] = await db.select().from(mentorReviews).where(eq(mentorReviews.bookingId, b1));
    expect(row.status).toBe('removed');
    expect(row.removedBy).not.toBeNull();
    const at = row.removedAt!.getTime();
    expect((await call('delete', `/admin/mentors/reviews/${b1}`, 'r6-a')).status).toBe(204);
    const [row2] = await db.select().from(mentorReviews).where(eq(mentorReviews.bookingId, b1));
    expect(row2.removedAt!.getTime()).toBe(at);
    const p = await call('get', `/mentors/${m}`, 'r6-x');
    const prof = p.body.mentor ?? p.body;
    expect(prof.ratingAvg).toBe(3);
    expect(prof.ratingCount).toBe(1);
    expect(prof.reviews).toHaveLength(1);
    const list = await call('get', '/mentors', 'r6-x');
    const card = list.body.mentors.find((c: { id?: string; userId?: string }) => (c.id ?? c.userId) === m);
    expect(card.ratingCount).toBe(1);
    const again = await review(b1, 'r6-s1');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('already_reviewed');
    const bk = await call('get', `/bookings/${b1}`, 'r6-s1');
    expect((bk.body.booking ?? bk.body).reviewed).toBe(true);
  });

  it('admin removal 404s for unknown, malformed, or unreviewed bookings', async () => {
    const m = await mentorOf('r7');
    const id = await book(m, 'r7-s');
    expect((await call('delete', `/admin/mentors/reviews/${newId()}`, 'r7-a')).status).toBe(404);
    expect((await call('delete', `/admin/mentors/reviews/nope`, 'r7-a')).status).toBe(404);
    expect((await call('delete', `/admin/mentors/reviews/${id}`, 'r7-a')).status).toBe(404);
  });
});
