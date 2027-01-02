import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { syllabusNodes, users } from '../db/schema';
import { cardSchedule, cards, reviewLogs, revisionSessions } from '../db/schema/revision';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { startOfLocalDay } from './time';

jest.setTimeout(60000);

describe('revision sessions api', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let subjectId: string;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
    [{ id: subjectId }] = await db.select({ id: syllabusNodes.id }).from(syllabusNodes).where(eq(syllabusNodes.level, 1)).limit(1);
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1/revision${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const mk = async (sub: string, n = 1, extra: object = {}) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push((await call('post', '/cards', sub, { front: `Q${i}`, back: `A${i}`, ...extra })).body.card.id);
    return out;
  };
  const start = async (sub: string, body: object = {}) => {
    const r = await call('post', '/sessions', sub, body);
    expect(r.status).toBe(201);
    return r.body.session as {
      id: string;
      total: number;
      answered: number;
      remaining: number;
      currentCardId: string;
      status: string;
      cards: { id: string; front: string; dueAt: string }[];
    };
  };
  const ans = (sub: string, sid: string, cardId: string, rating: string, clientSeq: number) =>
    call('post', `/sessions/${sid}/answer`, sub, { cardId, rating, clientSeq });
  const dayStart = (n: number) => startOfLocalDay(new Date(), 'Asia/Kolkata', n).toISOString();
  const overview = async (sub: string) => (await call('get', '/overview', sub)).body;

  it('401 without a token', async () => {
    expect((await call('get', '/overview')).status).toBe(401);
    expect((await call('post', '/sessions', undefined, {})).status).toBe(401);
  });

  it('409 nothing_to_review when no card is due, and validates the request', async () => {
    expect((await call('post', '/sessions', 's-0', {})).body.error.code).toBe('nothing_to_review');
    expect((await call('post', '/sessions', 's-0', { source: 'subject' })).status).toBe(400);
    expect((await call('post', '/sessions', 's-0', { source: 'notes' })).status).toBe(400);
    expect((await call('post', '/sessions', 's-0', { size: 0 })).status).toBe(400);
    expect((await call('post', '/sessions', 's-0', { size: 51 })).status).toBe(400);
  });

  it("acceptance: rate Good -> the card comes back tomorrow, recap says 1 reviewed, today's due count drops by one", async () => {
    const [a, b, c] = await mk('s-1', 3);
    expect((await overview('s-1')).today).toMatchObject({ due: 3, newCards: 3, toReview: 3 });
    const s = await start('s-1');
    expect(s).toMatchObject({ total: 3, answered: 0, remaining: 3, status: 'active' });
    const r = await ans('s-1', s.id, s.currentCardId, 'good', 1);
    expect(r.status).toBe(200);
    expect(r.body.card).toMatchObject({ state: 'review', intervalDays: 1, dueAt: dayStart(1) });
    expect(r.body.session).toMatchObject({ answered: 1, remaining: 2 });
    expect((await overview('s-1')).today.due).toBe(2);
    const recap = (await call('get', `/sessions/${s.id}/recap`, 's-1')).body;
    expect(recap).toMatchObject({ reviewed: 1, ratings: { good: 1, again: 0, hard: 0, easy: 0 }, nextDueAt: dayStart(1) });
    expect([a, b, c]).toContain(s.currentCardId);
  });

  it('answering is idempotent by client sequence: a replay changes nothing and says so', async () => {
    await mk('s-2', 2);
    const s = await start('s-2');
    const first = await ans('s-2', s.id, s.currentCardId, 'easy', 7);
    const again = await ans('s-2', s.id, s.currentCardId, 'easy', 7);
    expect(first.body.replayed).toBe(false);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.card.dueAt).toBe(first.body.card.dueAt);
    expect(await db.select().from(reviewLogs).where(eq(reviewLogs.cardId, s.currentCardId))).toHaveLength(1);
    // a different sequence number for a card that is already answered is refused
    expect((await ans('s-2', s.id, s.currentCardId, 'good', 8)).body.error.code).toBe('already_answered');
  });

  it('Forgot keeps the card in the session: it goes to the back, returns in 10 minutes, and counts once when finally remembered', async () => {
    await mk('s-3', 2);
    const s = await start('s-3');
    const [x, y] = s.cards.map((c) => c.id);
    const r1 = await ans('s-3', s.id, x, 'again', 1);
    expect(r1.body.card.state).toBe('learning');
    expect(new Date(r1.body.card.dueAt).getTime() - Date.now()).toBeLessThan(11 * 60_000);
    expect(r1.body.session).toMatchObject({ answered: 0, remaining: 2, currentCardId: y });
    await ans('s-3', s.id, y, 'good', 2);
    const r3 = await ans('s-3', s.id, x, 'good', 3);
    expect(r3.body.session).toMatchObject({ answered: 2, remaining: 0, status: 'finished', currentCardId: null });
    const recap = (await call('get', `/sessions/${s.id}/recap`, 's-3')).body;
    expect(recap.reviewed).toBe(2);
    expect(recap.ratings).toMatchObject({ again: 1, good: 2 });
    expect(recap.difficult.map((d: { id: string }) => d.id)).toEqual([x]);
    expect((await ans('s-3', s.id, x, 'good', 4)).body.error.code).toBe('session_closed');
  });

  it('a card forgotten twice leaves the session instead of looping until it is remembered', async () => {
    await mk('s-3b', 1);
    const s = await start('s-3b');
    const x = s.currentCardId;
    const first = await ans('s-3b', s.id, x, 'again', 1);
    expect(first.body.session).toMatchObject({ status: 'active', remaining: 1, currentCardId: x });
    expect((await call('get', `/sessions/${s.id}`, 's-3b')).body.session.cards[0].forgot).toBe(1);
    const second = await ans('s-3b', s.id, x, 'again', 2);
    expect(second.body.session).toMatchObject({ status: 'finished', answered: 1, remaining: 0, currentCardId: null });
    expect(second.body.card.state).toBe('learning');
    const recap = (await call('get', `/sessions/${s.id}/recap`, 's-3b')).body;
    expect(recap).toMatchObject({ reviewed: 1, ratings: { again: 2 } });
    // It is still due today, so the student can come back to it.
    expect((await overview('s-3b')).today.due).toBe(1);
    // Undo brings it back into the session.
    const undone = await call('post', `/sessions/${s.id}/undo`, 's-3b');
    expect(undone.body.session).toMatchObject({ status: 'active', remaining: 1, currentCardId: x });
  });

  it('answers for different cards can arrive in any order and at the same time', async () => {
    const ids = await mk('s-4', 4);
    const s = await start('s-4', { size: 4 });
    const results = await Promise.all(ids.map((id, i) => ans('s-4', s.id, id, 'good', 10 - i)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const got = (await call('get', `/sessions/${s.id}`, 's-4')).body.session;
    expect(got).toMatchObject({ answered: 4, remaining: 0, status: 'finished' });
  });

  it('undo restores the card exactly and puts it back at the front', async () => {
    const [id] = await mk('s-5', 1);
    const [u] = await db.select().from(users).where(eq(users.authSubject, 's-5'));
    const s = await start('s-5');
    const before = (await db.select().from(cardSchedule).where(eq(cardSchedule.cardId, id)))[0];
    await ans('s-5', s.id, id, 'easy', 1);
    expect((await db.select().from(cards).where(eq(cards.id, id)))[0].state).toBe('review');
    const u1 = await call('post', `/sessions/${s.id}/undo`, 's-5');
    expect(u1.status).toBe(200);
    expect(u1.body.session).toMatchObject({ answered: 0, remaining: 1, currentCardId: id, status: 'active' });
    const after = (await db.select().from(cardSchedule).where(eq(cardSchedule.cardId, id)))[0];
    expect(after).toMatchObject({ dueAt: before.dueAt, intervalDays: before.intervalDays, ease: before.ease, reps: before.reps, lapses: before.lapses });
    expect((await db.select().from(cards).where(eq(cards.id, id)))[0].state).toBe('new');
    expect((await call('post', `/sessions/${s.id}/undo`, 's-5')).body.error.code).toBe('nothing_to_undo');
    // the undone rating no longer counts, and can be answered again with a new sequence number
    expect((await call('get', `/sessions/${s.id}/recap`, 's-5')).body.reviewed).toBe(0);
    expect((await ans('s-5', s.id, id, 'good', 2)).status).toBe(200);
    expect((await db.select().from(reviewLogs).where(eq(reviewLogs.userId, u.id))).filter((l) => l.undoneAt).length).toBe(1);
  });

  it('pause blocks answers, resume continues, and a pause older than 24 hours expires', async () => {
    await mk('s-6', 2);
    const s = await start('s-6');
    expect((await call('post', `/sessions/${s.id}/pause`, 's-6')).body.session.status).toBe('paused');
    expect((await ans('s-6', s.id, s.currentCardId, 'good', 1)).body.error.code).toBe('session_paused');
    expect((await call('get', '/overview', 's-6')).body.resume).toMatchObject({ id: s.id, status: 'paused' });
    expect((await call('post', `/sessions/${s.id}/resume`, 's-6')).body.session.status).toBe('active');
    expect((await ans('s-6', s.id, s.currentCardId, 'good', 1)).status).toBe(200);
    await call('post', `/sessions/${s.id}/pause`, 's-6');
    await db
      .update(revisionSessions)
      .set({ pausedAt: new Date(Date.now() - 25 * 3600_000) })
      .where(eq(revisionSessions.id, s.id));
    expect((await call('post', `/sessions/${s.id}/resume`, 's-6')).body.error.code).toBe('session_expired');
    expect((await call('get', `/sessions/${s.id}`, 's-6')).body.session.status).toBe('abandoned');
    expect((await call('get', '/overview', 's-6')).body.resume).toBeNull();
  });

  it('finish ends a session early; starting a new session closes an old one', async () => {
    await mk('s-7', 3);
    const s1 = await start('s-7');
    const s2 = await start('s-7');
    expect((await call('get', `/sessions/${s1.id}`, 's-7')).body.session.status).toBe('abandoned');
    const f = await call('post', `/sessions/${s2.id}/finish`, 's-7');
    expect(f.body.session.status).toBe('finished');
    expect((await call('post', `/sessions/${s1.id}/finish`, 's-7')).status).toBe(409);
    expect((await call('post', `/sessions/${s2.id}/pause`, 's-7')).status).toBe(409);
  });

  it('daily limits: the due queue stops at the new-card limit, and what was done today counts against it', async () => {
    await mk('s-8', 4);
    expect((await call('put', '/prefs', 's-8', { newLimit: 2 })).body.prefs).toMatchObject({ newLimit: 2, dailyReviewLimit: 30 });
    expect((await overview('s-8')).today).toMatchObject({ due: 4, newCards: 4, toReview: 2 });
    const s = await start('s-8', { size: 10 });
    expect(s.total).toBe(2);
    await ans('s-8', s.id, s.cards[0].id, 'good', 1);
    await call('post', `/sessions/${s.id}/finish`, 's-8');
    expect((await overview('s-8')).limits).toMatchObject({ newLeft: 1 });
    expect((await start('s-8', { size: 10 })).total).toBe(1);
  });

  it('a custom subject session includes cards that are not due yet, after the due ones', async () => {
    const [due] = await mk('s-9', 1, { subjectNodeId: subjectId });
    const [later] = await mk('s-9', 1, { subjectNodeId: subjectId, startDate: '2099-01-01' });
    await mk('s-9', 1); // another subject: not included
    const s = await start('s-9', { source: 'subject', subjectNodeId: subjectId, size: 5 });
    expect(s.cards.map((c) => c.id)).toEqual([due, later]);
  });

  it('orders the due queue most-overdue-first', async () => {
    const [a, b] = await mk('s-10', 2);
    const [u] = await db.select().from(users).where(eq(users.authSubject, 's-10'));
    await db.update(cards).set({ state: 'review' }).where(eq(cards.userId, u.id));
    await db
      .update(cardSchedule)
      .set({ dueAt: new Date(Date.now() - 2 * 86_400_000), intervalDays: 10 })
      .where(eq(cardSchedule.cardId, a));
    await db
      .update(cardSchedule)
      .set({ dueAt: new Date(Date.now() - 2 * 86_400_000), intervalDays: 1 })
      .where(eq(cardSchedule.cardId, b));
    const s = await start('s-10');
    expect(s.cards.map((c) => c.id)).toEqual([b, a]); // 2 days late on a 1-day card outranks 2 days late on a 10-day card
    expect((await overview('s-10')).today.overdue).toBe(2);
  });

  it('schedule: counts by local day for the next 14 days, overdue on day 0', async () => {
    const [a, b, c] = await mk('s-11', 3);
    const [u] = await db.select().from(users).where(eq(users.authSubject, 's-11'));
    await db.update(cards).set({ state: 'review' }).where(eq(cards.userId, u.id));
    await db
      .update(cardSchedule)
      .set({ dueAt: new Date(Date.now() - 3 * 86_400_000) })
      .where(eq(cardSchedule.cardId, a));
    await db
      .update(cardSchedule)
      .set({ dueAt: new Date(dayStart(2)) })
      .where(eq(cardSchedule.cardId, b));
    await db
      .update(cardSchedule)
      .set({ dueAt: new Date(dayStart(20)) })
      .where(eq(cardSchedule.cardId, c));
    const r = (await call('get', '/schedule', 's-11')).body;
    expect(r.days).toHaveLength(14);
    expect(r.days[0].count).toBe(1);
    expect(r.days[2].count).toBe(1);
    expect(r.total).toBe(2);
    expect((await call('get', '/schedule?days=0', 's-11')).status).toBe(400);
  });

  it('trends: withheld under 20 reviews; then retention, streak, per-day counts and the subject forgotten most', async () => {
    const sub = 'trend-1';
    const [card] = await mk(sub, 1, { subjectNodeId: subjectId });
    const empty = (await call('get', '/trends', sub)).body;
    expect(empty).toMatchObject({ days: 30, enough: false, reviews: 0, retention: null, streak: 0, hardest: [] });
    expect(empty.byDay).toHaveLength(30);

    const [{ id: userId }] = await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub));
    const log = (daysAgo: number, rating: 'again' | 'hard' | 'good' | 'easy', n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: crypto.randomUUID(),
        cardId: card,
        userId,
        ratedAt: new Date(new Date(dayStart(-daysAgo)).getTime() + (i + 1) * 60_000),
        rating,
        timeMs: 1000,
        prevState: 'new' as const,
        nextState: 'review' as const,
        prevSchedule: {},
        nextDueAt: new Date(),
      }));
    await db.insert(reviewLogs).values(log(0, 'good', 8));
    expect((await call('get', '/trends', sub)).body).toMatchObject({ enough: false, retention: null, reviews: 8, streak: 1 });
    await db.insert(reviewLogs).values([...log(1, 'good', 6), ...log(1, 'again', 4), ...log(2, 'easy', 2)]);
    const r = (await call('get', '/trends?days=7', sub)).body;
    expect(r).toMatchObject({ days: 7, enough: true, reviews: 20, retention: 80, streak: 3, timeMs: 20000 });
    expect(r.byDay.slice(-3).map((d: { count: number }) => d.count)).toEqual([2, 10, 8]);
    expect(r.hardest).toEqual([{ id: subjectId, title: expect.any(String), forgot: 4 }]);
    // an undone answer is not counted, and a gap ends the streak
    await db.update(reviewLogs).set({ undoneAt: new Date() }).where(eq(reviewLogs.userId, userId));
    expect((await call('get', '/trends', sub)).body).toMatchObject({ reviews: 0, streak: 0 });
    expect((await call('get', '/trends?days=3', sub)).status).toBe(400);
    expect((await call('get', '/trends', 'trend-other')).body.reviews).toBe(0);
  });

  it('prefs: defaults, validation, reminder time', async () => {
    expect((await call('get', '/prefs', 's-12')).body.prefs).toEqual({ dailyReviewLimit: 30, newLimit: 10, reminderTime: null });
    expect((await call('put', '/prefs', 's-12', { reminderTime: '07:30', dailyReviewLimit: 50 })).body.prefs).toEqual({
      dailyReviewLimit: 50,
      newLimit: 10,
      reminderTime: '07:30',
    });
    expect((await call('put', '/prefs', 's-12', { reminderTime: '25:00' })).status).toBe(400);
    expect((await call('put', '/prefs', 's-12', { dailyReviewLimit: 1 })).status).toBe(400);
    expect((await call('put', '/prefs', 's-12', { extra: 1 })).status).toBe(400);
    expect((await call('put', '/prefs', 's-12', { reminderTime: null })).body.prefs.reminderTime).toBeNull();
  });

  it('rejects a bad rating and an unknown card', async () => {
    await mk('s-13', 1);
    const s = await start('s-13');
    expect((await call('post', `/sessions/${s.id}/answer`, 's-13', { cardId: s.currentCardId, rating: 'meh', clientSeq: 1 })).status).toBe(400);
    expect((await call('post', `/sessions/${s.id}/answer`, 's-13', { cardId: s.currentCardId, rating: 'good' })).status).toBe(400);
    expect((await ans('s-13', s.id, '00000000-0000-4000-8000-000000000000', 'good', 1)).status).toBe(404);
  });

  it('a suspended card cannot be answered', async () => {
    const [id] = await mk('s-14', 2);
    const s = await start('s-14');
    await call('post', `/cards/${id}/suspend`, 's-14');
    expect((await ans('s-14', s.id, id, 'good', 1)).body.error.code).toBe('invalid_state');
  });

  it("isolation: another user gets 404 on every session route, and cannot answer with their own card in someone else's session", async () => {
    const [mine] = await mk('iso-a', 1);
    const s = await start('iso-a');
    const [theirs] = await mk('iso-b', 1);
    for (const [m, p, b] of [
      ['get', `/sessions/${s.id}`],
      ['post', `/sessions/${s.id}/answer`, { cardId: mine, rating: 'good', clientSeq: 1 }],
      ['post', `/sessions/${s.id}/answer`, { cardId: theirs, rating: 'good', clientSeq: 1 }],
      ['post', `/sessions/${s.id}/undo`],
      ['post', `/sessions/${s.id}/pause`],
      ['post', `/sessions/${s.id}/resume`],
      ['post', `/sessions/${s.id}/finish`],
      ['get', `/sessions/${s.id}/recap`],
    ] as const)
      expect((await call(m, p, 'iso-b', b as object | undefined)).status).toBe(404);
    expect((await call('get', '/sessions/nope', 'iso-b')).status).toBe(404);
    expect((await overview('iso-b')).resume).toBeNull();
    expect((await call('get', `/sessions/${s.id}`, 'iso-a')).body.session).toMatchObject({ answered: 0, status: 'active' });
  });
});
