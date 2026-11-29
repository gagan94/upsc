import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { localDateOf } from '../common/dates';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { availabilityBlocks, availabilityRules, bookings, mentorProfiles } from '../db/schema/mentorship';
import type { SeedContext } from '../seed/run-seed';
import { seedBilling } from '../seed/seed-billing';

jest.setTimeout(30000);

const PROFILE = {
  headline: 'Ex-IAS, GS and Ethics mentor',
  bio: 'I help aspirants build answer-writing discipline and a sustainable plan.',
  expertiseTags: ['GS2', 'Ethics'],
  languages: ['English', 'Hindi'],
  sessionMinutes: 45,
  meetingLink: 'https://meet.example.com/asha',
  timezone: 'Asia/Kolkata',
  acceptsNew: true,
};

describe('mentor profile and availability', () => {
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

  const call = async (method: 'get' | 'put', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const userId = async (sub: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub)))[0].id;
  const makeMentor = async (sub: string) => {
    await call('get', '/me', sub);
    await db.update(users).set({ roles: ['student', 'mentor'] }).where(eq(users.authSubject, sub));
    const id = await userId(sub);
    await db.insert(mentorProfiles).values({
      userId: id,
      headline: 'Seed headline',
      bio: 'Seed bio that is long enough.',
      expertiseTags: ['GS1'],
      languages: ['English'],
      approvedAt: new Date(),
    });
    return id;
  };
  const rule = (weekday: number, startMinute: number, endMinute: number) => ({ weekday, startMinute, endMinute });
  const future = (days: number) => {
    const d = new Date(Date.now() + days * 86400000);
    return localDateOf(d, 'Asia/Kolkata');
  };

  it('student gets 403, anonymous 401', async () => {
    expect((await call('get', '/mentor/profile')).status).toBe(401);
    expect((await call('get', '/mentor/availability')).status).toBe(401);
    for (const [m, p] of [['get', '/mentor/profile'], ['put', '/mentor/availability']] as const) {
      expect((await call(m, p, 'stu-1', { rules: [], blocks: [] })).status).toBe(403);
    }
  });

  it('profile round-trip and validation', async () => {
    await makeMentor('mp-a');
    const put = await call('put', '/mentor/profile', 'mp-a', PROFILE);
    expect(put.status).toBe(200);
    const get = await call('get', '/mentor/profile', 'mp-a');
    expect(get.body.profile).toEqual(PROFILE);
    expect((await call('put', '/mentor/profile', 'mp-a', { ...PROFILE, meetingLink: null })).body.profile.meetingLink).toBeNull();
    for (const bad of [
      { meetingLink: 'http://meet.example.com/x' },
      { meetingLink: 'https://' + 'a'.repeat(300) },
      { sessionMinutes: 50 },
      { headline: 'abc' },
      { bio: 'too short' },
      { timezone: 'Mars/Base' },
    ]) {
      const r = await call('put', '/mentor/profile', 'mp-a', { ...PROFILE, ...bad });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('validation_failed');
    }
  });

  it('availability round-trip; touching ranges allowed', async () => {
    await makeMentor('av-a');
    const body = {
      rules: [rule(0, 600, 660), rule(0, 660, 720), rule(2, 0, 1440)],
      blocks: [future(3), future(1)],
    };
    const put = await call('put', '/mentor/availability', 'av-a', body);
    expect(put.status).toBe(200);
    const get = await call('get', '/mentor/availability', 'av-a');
    expect(get.body.rules.map(({ id: _i, ...r }: any) => r)).toEqual(
      expect.arrayContaining(body.rules),
    );
    expect(get.body.rules).toHaveLength(3);
    expect(get.body.rules[0].id).toEqual(expect.any(String));
    expect(get.body.blocks.map((b: any) => b.date)).toEqual([future(1), future(3)]);
    // today allowed, replace shrinks
    const again = await call('put', '/mentor/availability', 'av-a', { rules: [], blocks: [future(0)] });
    expect(again.status).toBe(200);
    const g2 = await call('get', '/mentor/availability', 'av-a');
    expect(g2.body.rules).toEqual([]);
    expect(g2.body.blocks).toHaveLength(1);
  });

  it('rejects invalid availability and leaves existing untouched', async () => {
    await makeMentor('av-b');
    expect((await call('put', '/mentor/availability', 'av-b', { rules: [rule(1, 600, 660)], blocks: [] })).status).toBe(200);
    const cases: object[] = [
      { rules: [rule(1, 600, 700), rule(1, 660, 720)], blocks: [] },
      { rules: [rule(1, 600, 1500)], blocks: [] },
      { rules: [rule(1, 601, 660)], blocks: [] },
      { rules: [rule(1, 660, 660)], blocks: [] },
      { rules: [rule(1, 700, 600)], blocks: [] },
      { rules: [rule(7, 600, 660)], blocks: [] },
      { rules: [], blocks: [future(-1)] },
      { rules: [], blocks: ['not-a-date'] },
      { rules: [], blocks: Array.from({ length: 61 }, (_, i) => future(i)) },
      { rules: Array.from({ length: 21 }, (_, i) => rule(i % 7, 0, 15)), blocks: [] },
    ];
    for (const c of cases) {
      const r = await call('put', '/mentor/availability', 'av-b', c);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('validation_failed');
    }
    const g = await call('get', '/mentor/availability', 'av-b');
    expect(g.body.rules).toHaveLength(1);
  });

  it('replacing availability keeps existing bookings; mentors are isolated', async () => {
    const a = await makeMentor('iso-a');
    const b = await makeMentor('iso-b');
    await call('get', '/me', 'iso-s');
    const s = await userId('iso-s');
    const start = new Date(Date.now() + 5 * 86400000);
    await db.insert(bookings).values({
      id: newId(),
      studentId: s,
      mentorId: a,
      startAt: start,
      endAt: new Date(start.getTime() + 1800000),
      goal: 'g',
    });
    await call('put', '/mentor/availability', 'iso-b', { rules: [rule(3, 600, 720)], blocks: [future(4)] });
    await call('put', '/mentor/availability', 'iso-a', { rules: [rule(1, 600, 720)], blocks: [] });
    await call('put', '/mentor/availability', 'iso-a', { rules: [], blocks: [] });
    expect(await db.select().from(bookings).where(eq(bookings.mentorId, a))).toHaveLength(1);
    expect(await db.select().from(availabilityRules).where(eq(availabilityRules.mentorId, b))).toHaveLength(1);
    expect(await db.select().from(availabilityBlocks).where(eq(availabilityBlocks.mentorId, b))).toHaveLength(1);
    expect(await db.select().from(availabilityRules).where(eq(availabilityRules.mentorId, a))).toHaveLength(0);
  });
});
