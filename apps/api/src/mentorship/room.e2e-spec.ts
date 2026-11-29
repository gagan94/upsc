import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { bookings, mentorProfiles } from '../db/schema/mentorship';

jest.setTimeout(30000);
const MIN = 60_000;
const LINK = 'https://meet.example/room-1';

function suite(name: string, demoMode: boolean) {
  describe(name, () => {
    let app: INestApplication;
    let db: Db;
    let close: () => Promise<void>;
    beforeAll(async () => {
      ({ app, db, close } = await createTestApp({
        config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET }, demoMode },
      }));
    });
    afterAll(() => close());

    const call = async (method: 'get' | 'post', path: string, sub?: string) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`);
      return sub ? r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`) : r;
    };
    const makeUser = async (sub: string) => {
      await call('get', '/me', sub);
      return (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub)))[0].id;
    };
    const setup = async (tag: string, startInMin: number, link: string | null = LINK) => {
      const m = await makeUser(`${tag}-m`);
      const s = await makeUser(`${tag}-s`);
      await makeUser(`${tag}-x`);
      await db.update(users).set({ roles: ['student', 'mentor'] }).where(eq(users.id, m));
      await db.insert(mentorProfiles).values({
        userId: m, headline: 'h', bio: 'Seed bio that is long enough.', expertiseTags: ['GS1'],
        languages: ['English'], approvedAt: new Date(), meetingLink: link,
      });
      const start = new Date(Date.now() + startInMin * MIN);
      const id = newId();
      await db.insert(bookings).values({
        id, studentId: s, mentorId: m, startAt: start, endAt: new Date(start.getTime() + 45 * MIN), goal: 'Review my GS2 answers',
      });
      return { id, start };
    };

    it('requires auth', async () => {
      expect((await call('get', `/bookings/${newId()}/room`)).status).toBe(401);
      expect((await call('post', `/bookings/${newId()}/end`)).status).toBe(401);
    });

    if (!demoMode) {
      it('room before the window is 409 with opensAt', async () => {
        const { id, start } = await setup('r1', 60);
        const r = await call('get', `/bookings/${id}/room`, 'r1-s');
        expect(r.status).toBe(409);
        expect(r.body.error.code).toBe('room_not_open');
        expect(r.body.error.opensAt).toBe(new Date(start.getTime() - 10 * MIN).toISOString());
      });

      it('inside the window: student and mentor 200, third user 404, malformed 404', async () => {
        const { id } = await setup('r2', 5);
        for (const who of ['r2-s', 'r2-m']) {
          const r = await call('get', `/bookings/${id}/room`, who);
          expect(r.status).toBe(200);
          expect(r.body.video).toEqual({
            kind: 'placeholder', meetingLink: LINK,
            message: "Live video is coming soon. Join using the mentor's meeting link.",
          });
          expect(r.body.canEnd).toBe(false);
          expect(r.body.booking.id).toBe(id);
          expect(typeof r.body.now).toBe('string');
        }
        expect((await call('get', `/bookings/${id}/room`, 'r2-x')).status).toBe(404);
        expect((await call('get', '/bookings/nope/room', 'r2-s')).status).toBe(404);
        expect((await call('post', `/bookings/${id}/end`, 'r2-x')).status).toBe(404);
      });

      it('null meeting link is passed through', async () => {
        const { id } = await setup('r3', 5, null);
        expect((await call('get', `/bookings/${id}/room`, 'r3-s')).body.video.meetingLink).toBeNull();
      });

      it('End session before start is 409; after start completes; twice is idempotent', async () => {
        const early = await setup('e1', 5);
        const r0 = await call('post', `/bookings/${early.id}/end`, 'e1-s');
        expect(r0.status).toBe(409);
        expect(r0.body.error.code).toBe('room_not_open');

        const { id } = await setup('e2', -5);
        const room = await call('get', `/bookings/${id}/room`, 'e2-s');
        expect(room.body.canEnd).toBe(true);
        const a = await call('post', `/bookings/${id}/end`, 'e2-m');
        expect(a.status).toBe(200);
        expect(a.body.booking.status).toBe('completed');
        const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
        const at = row.completedAt!.getTime();
        const b = await call('post', `/bookings/${id}/end`, 'e2-s');
        expect(b.body.booking.status).toBe('completed');
        const [row2] = await db.select().from(bookings).where(eq(bookings.id, id));
        expect(row2.completedAt!.getTime()).toBe(at);
        expect((await call('get', `/bookings/${id}/room`, 'e2-s')).body.canEnd).toBe(false);
      });

      it('after end + 10 min the room is read-only and settled', async () => {
        const { id } = await setup('p1', -70);
        const r = await call('get', `/bookings/${id}/room`, 'p1-s');
        expect(r.status).toBe(200);
        expect(r.body.canEnd).toBe(false);
        expect(r.body.booking.status).toBe('completed');
      });
    } else {
      it('demoMode opens and ends a booking next week', async () => {
        const { id } = await setup('d1', 7 * 24 * 60);
        const r = await call('get', `/bookings/${id}/room`, 'd1-s');
        expect(r.status).toBe(200);
        expect(r.body.canEnd).toBe(true);
        const e = await call('post', `/bookings/${id}/end`, 'd1-m');
        expect(e.status).toBe(200);
        expect(e.body.booking.status).toBe('completed');
      });
    }
  });
}

suite('room (normal)', false);
suite('room (demoMode)', true);
