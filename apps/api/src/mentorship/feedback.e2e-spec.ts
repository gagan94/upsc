import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { tasks, users } from '../db/schema';
import { FeedbackService } from './feedback.service';
import { bookings, feedbackTaskAdds, mentorProfiles } from '../db/schema/mentorship';

jest.setTimeout(30000);
const MIN = 60_000;

describe('mentor feedback', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post', path: string, sub?: string, body?: unknown) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body === undefined ? r : r.send(body as object);
  };
  const makeUser = async (sub: string, roles?: string[]) => {
    await call('get', '/me', sub);
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub));
    if (roles) await db.update(users).set({ roles }).where(eq(users.id, u.id));
    return u.id;
  };
  const setup = async (tag: string, startInMin = -120) => {
    const m = await makeUser(`${tag}-m`, ['student', 'mentor']);
    const s = await makeUser(`${tag}-s`);
    await makeUser(`${tag}-x`);
    await makeUser(`${tag}-m2`, ['student', 'mentor']);
    await makeUser(`${tag}-a`, ['student', 'admin']);
    await db.insert(mentorProfiles).values({
      userId: m, headline: 'h', bio: 'Seed bio that is long enough.', expertiseTags: ['GS1'],
      languages: ['English'], approvedAt: new Date(),
    });
    const start = new Date(Date.now() + startInMin * MIN);
    const id = newId();
    await db.insert(bookings).values({
      id, studentId: s, mentorId: m, startAt: start, endAt: new Date(start.getTime() + 45 * MIN), goal: 'Private goal text',
    });
    return { id, s };
  };
  const body = {
    wentWell: 'Clear structure', improve: 'Add examples', nextAction: 'Rewrite Q2',
    tasks: [{ title: 'Rewrite Q2', dueDate: '2030-01-15' }, { title: 'Read ARC report' }],
  };
  const publish = (id: string, sub: string, b: unknown = body) => call('post', `/mentor/bookings/${id}/feedback`, sub, b);

  it('requires auth', async () => {
    expect((await publish(newId(), undefined as never)).status).toBe(401);
    expect((await call('get', `/bookings/${newId()}/feedback`)).status).toBe(401);
    expect((await call('post', `/bookings/${newId()}/feedback/tasks/x/add`)).status).toBe(401);
  });

  it('publishes for a completed booking; student reads with added:false', async () => {
    const { id } = await setup('f1');
    const r = await publish(id, 'f1-m');
    expect(r.status).toBe(201);
    expect(r.body.feedback.tasks).toHaveLength(2);
    expect(r.body.feedback.tasks[1].dueDate).toBeNull();
    const g = await call('get', `/bookings/${id}/feedback`, 'f1-s');
    expect(g.status).toBe(200);
    expect(g.body.feedback.wentWell).toBe('Clear structure');
    expect(g.body.feedback.tasks.every((t: { added: boolean; id: string }) => t.added === false && !!t.id)).toBe(true);
    expect(typeof g.body.feedback.publishedAt).toBe('string');
    expect((await call('get', `/bookings/${id}/feedback`, 'f1-m')).status).toBe(200);
    expect((await call('get', `/bookings/${id}/feedback`, 'f1-a')).status).toBe(200);
  });

  it('null before publish; 409 before completion; second publish 409', async () => {
    const { id } = await setup('f2');
    expect((await call('get', `/bookings/${id}/feedback`, 'f2-s')).body).toEqual({ feedback: null });
    const early = await setup('f2e', 60);
    const e = await publish(early.id, 'f2e-m');
    expect(e.status).toBe(409);
    expect(e.body.error.code).toBe('not_completed');
    expect((await publish(id, 'f2-m')).status).toBe(201);
    const again = await publish(id, 'f2-m');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('already_published');
  });

  it('privacy: others get 404, identical to a missing booking; no auth 401', async () => {
    const { id } = await setup('f3');
    await publish(id, 'f3-m');
    const missing = await call('get', `/bookings/${newId()}/feedback`, 'f3-x');
    for (const who of ['f3-x', 'f3-m2']) {
      const r = await call('get', `/bookings/${id}/feedback`, who);
      expect(r.status).toBe(404);
      expect(r.body).toEqual(missing.body);
    }
    expect((await call('get', `/bookings/${id}/feedback`)).status).toBe(401);
    expect((await call('get', '/bookings/nope/feedback', 'f3-s')).status).toBe(404);
    expect((await call('get', `/bookings/${newId()}/feedback`, 'f3-a')).status).toBe(404);
  });

  it("another mentor cannot publish on someone else's booking; non-mentor 403; validation 400", async () => {
    const { id } = await setup('f4');
    expect((await publish(id, 'f4-m2')).status).toBe(404);
    expect((await publish('nope', 'f4-m')).status).toBe(404);
    expect((await publish(id, 'f4-s')).status).toBe(403);
    for (const b of [
      { ...body, wentWell: '' },
      { ...body, nextAction: 'x'.repeat(1001) },
      { ...body, tasks: Array.from({ length: 9 }, () => ({ title: 't' })) },
      { ...body, tasks: [{ title: 't', dueDate: '2030-02-31' }] },
      { ...body, tasks: [{ title: 't', dueDate: '15-01-2030' }] },
    ]) {
      const r = await publish(id, 'f4-m', b);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('validation_failed');
    }
    expect((await publish(id, 'f4-m', { wentWell: 'a', improve: 'b', nextAction: 'c' })).status).toBe(201);
  });

  it('adding a suggestion creates one linked planner task, idempotently', async () => {
    const { id, s } = await setup('f5');
    const pub = await publish(id, 'f5-m');
    const sug = pub.body.feedback.tasks[0].id as string;
    const a = await call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f5-s');
    expect(a.status).toBe(200);
    expect(a.body.task.title).toBe('Rewrite Q2');
    expect(a.body.task.scheduledStart).toBe('2030-01-15T03:30:00.000Z');
    expect(a.body.task.linked).toEqual({ type: 'mentor_session', id, href: `/mentorship/sessions/${id}` });
    expect(a.body.task.source).toBe('system');
    const [b, c] = await Promise.all([
      call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f5-s'),
      call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f5-s'),
    ]);
    expect(b.body.task.id).toBe(a.body.task.id);
    expect(c.body.task.id).toBe(a.body.task.id);
    expect((await db.select().from(tasks).where(eq(tasks.userId, s))).filter((t) => t.title === 'Rewrite Q2')).toHaveLength(1);
    const g = await call('get', `/bookings/${id}/feedback`, 'f5-s');
    expect(g.body.feedback.tasks.map((t: { added: boolean }) => t.added)).toEqual([true, false]);
    const noDue = await call('post', `/bookings/${id}/feedback/tasks/${pub.body.feedback.tasks[1].id}/add`, 'f5-s');
    expect(noDue.body.task.scheduledStart).toBeNull();
  });

  it('concurrent first adds of a fresh suggestion create exactly one task and one add row', async () => {
    const { id, s } = await setup('f7');
    const pub = await publish(id, 'f7-m');
    const sug = pub.body.feedback.tasks[0].id as string;
    const rs = await Promise.all(
      [0, 1, 2].map(() => call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f7-s')),
    );
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(rs.map((r) => r.body.task.id)).size).toBe(1);
    expect((await db.select().from(tasks).where(eq(tasks.userId, s))).filter((t) => t.title === 'Rewrite Q2')).toHaveLength(1);
    const adds = await db.select().from(feedbackTaskAdds).where(eq(feedbackTaskAdds.bookingId, id));
    expect(adds).toHaveLength(1);
    expect(adds[0].taskId).toBe(rs[0].body.task.id);
  });

  it('losing the add race rolls back the new task and returns the winner (no orphan)', async () => {
    const { id, s } = await setup('f8');
    const pub = await publish(id, 'f8-m');
    const sug = pub.body.feedback.tasks[0].id as string;
    const winner = await call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f8-s');
    // Simulate the race: the fast-path lookup misses (as if the winner had not committed yet).
    const svc = app.get(FeedbackService) as unknown as { existingTask: (...a: unknown[]) => Promise<unknown> };
    const spy = jest.spyOn(svc, 'existingTask').mockImplementationOnce(async () => null);
    const loser = await call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, 'f8-s');
    expect(spy).toHaveBeenCalledTimes(2); // fast path (mocked miss) + post-rollback lookup
    spy.mockRestore();
    expect(loser.status).toBe(200);
    expect(loser.body.task.id).toBe(winner.body.task.id);
    expect((await db.select().from(tasks).where(eq(tasks.userId, s))).filter((t) => t.title === 'Rewrite Q2')).toHaveLength(1);
    expect(await db.select().from(feedbackTaskAdds).where(eq(feedbackTaskAdds.bookingId, id))).toHaveLength(1);
  });

  it('only the student may add; unknown suggestion 404', async () => {
    const { id } = await setup('f6');
    const pub = await publish(id, 'f6-m');
    const sug = pub.body.feedback.tasks[0].id as string;
    for (const who of ['f6-m', 'f6-a', 'f6-x']) {
      expect((await call('post', `/bookings/${id}/feedback/tasks/${sug}/add`, who)).status).toBe(404);
    }
    expect((await call('post', `/bookings/${id}/feedback/tasks/${newId()}/add`, 'f6-s')).status).toBe(404);
    const none = await setup('f6b');
    expect((await call('post', `/bookings/${none.id}/feedback/tasks/x/add`, 'f6b-s')).status).toBe(404);
  });
});
