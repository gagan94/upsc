import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { planEntitlements, plans, users } from '../db/schema';
import { cardSchedule } from '../db/schema/revision';
import { seedBilling } from '../seed/seed-billing';
import type { SeedContext } from '../seed/run-seed';
import { startOfLocalDay } from './time';

jest.setTimeout(60000);

describe('revision cards api', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    await seedBilling(db, {} as SeedContext);
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1/revision${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const mk = async (sub: string, body: object = {}) => {
    const r = await call('post', '/cards', sub, { front: 'What is the Preamble?', back: 'The introduction to the Constitution.', ...body });
    expect(r.status).toBe(201);
    return r.body.card as { id: string; state: string; dueAt: string; front: string; type: string; tags: string[] };
  };
  const ids = async (sub: string, qs = '') => ((await call('get', `/cards${qs}`, sub)).body.cards as { id: string }[]).map((c) => c.id);
  const today = () => startOfLocalDay(new Date(), 'Asia/Kolkata', 0);

  it('401 without a token', async () => {
    expect((await call('get', '/cards')).status).toBe(401);
    expect((await call('post', '/cards', undefined, {})).status).toBe(401);
  });

  it('creates a card that is new and due from the start of today (IST)', async () => {
    const c = await mk('c-1', { tags: ['polity'] });
    expect(c).toMatchObject({ state: 'new', type: 'qa', tags: ['polity'] });
    expect(c.dueAt).toBe(today().toISOString());
  });

  it('can start on a later date, and rejects a malformed date', async () => {
    const c = await mk('c-1', { startDate: '2099-01-10' });
    expect(new Date(c.dueAt).getTime()).toBeGreaterThan(Date.now());
    expect((await call('post', '/cards', 'c-1', { front: 'a', back: 'b', startDate: '2099-13-40' })).status).toBe(400);
  });

  it('validates the sides: both required, trimmed, at most 2000 characters, no mistake type by hand', async () => {
    expect((await call('post', '/cards', 'c-1', { front: '  ', back: 'x' })).status).toBe(400);
    expect((await call('post', '/cards', 'c-1', { front: 'x' })).status).toBe(400);
    expect((await call('post', '/cards', 'c-1', { front: 'x'.repeat(2001), back: 'y' })).status).toBe(400);
    expect((await call('post', '/cards', 'c-1', { front: 'x', back: 'y', type: 'mistake' })).status).toBe(400);
    expect((await mk('c-1', { front: 'x'.repeat(2000), type: 'cloze' })).type).toBe('cloze');
  });

  it('gets, edits and deletes a card', async () => {
    const c = await mk('c-2');
    expect((await call('get', `/cards/${c.id}`, 'c-2')).body.card.front).toBe(c.front);
    const p = await call('patch', `/cards/${c.id}`, 'c-2', { front: 'New front', tags: ['a', 'b'] });
    expect(p.status).toBe(200);
    expect(p.body.card).toMatchObject({ front: 'New front', tags: ['a', 'b'] });
    expect((await call('patch', `/cards/${c.id}`, 'c-2', { state: 'review' })).status).toBe(400); // strict: state is not editable
    expect((await call('delete', `/cards/${c.id}`, 'c-2')).status).toBe(204);
    expect((await call('get', `/cards/${c.id}`, 'c-2')).status).toBe(404);
    expect(await ids('c-2')).not.toContain(c.id);
  });

  it('filters by due, state, type and text, and pages', async () => {
    const a = await mk('c-3', { front: 'Alpha federal question' });
    const b = await mk('c-3', { front: 'Beta', type: 'cloze', startDate: '2099-01-10' });
    const c = await mk('c-3', { front: 'Gamma' });
    await call('post', `/cards/${c.id}/suspend`, 'c-3');
    expect((await ids('c-3', '?due=today')).sort()).toEqual([a.id].sort());
    expect(await ids('c-3', '?due=upcoming')).toEqual([b.id]);
    expect(await ids('c-3', '?due=overdue')).toEqual([]);
    expect(await ids('c-3', '?type=cloze')).toEqual([b.id]);
    expect(await ids('c-3', '?state=suspended')).toEqual([c.id]);
    expect(await ids('c-3', '?q=FEDERAL')).toEqual([a.id]);
    expect(await ids('c-3', '?q=%25')).toEqual([]); // a literal percent sign is not a wildcard
    const page1 = (await call('get', '/cards?limit=2', 'c-3')).body;
    expect(page1.cards).toHaveLength(2);
    expect(page1.total).toBe(3);
    const page2 = (await call('get', `/cards?limit=2&cursor=${page1.nextCursor}`, 'c-3')).body;
    expect(page2.cards).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect((await call('get', '/cards?limit=0', 'c-3')).status).toBe(400);
  });

  it('suspend hides a card from due lists and unsuspend brings it back; archive hides it from lists', async () => {
    const c = await mk('c-4');
    expect((await call('post', `/cards/${c.id}/suspend`, 'c-4')).body.card).toMatchObject({ state: 'suspended', dueAt: null });
    expect(await ids('c-4', '?due=today')).toEqual([]);
    expect((await call('post', `/cards/${c.id}/unsuspend`, 'c-4')).body.card.state).toBe('new');
    expect((await call('post', `/cards/${c.id}/archive`, 'c-4')).body.card.state).toBe('archived');
    expect(await ids('c-4')).toEqual([]);
    expect(await ids('c-4', '?state=archived')).toEqual([c.id]);
    expect((await call('post', `/cards/${c.id}/unarchive`, 'c-4')).body.card.state).toBe('new');
  });

  it('reschedules to a local date, but not a suspended card', async () => {
    const c = await mk('c-5');
    const r = await call('post', `/cards/${c.id}/reschedule`, 'c-5', { date: '2099-02-03' });
    expect(r.status).toBe(200);
    expect(r.body.card.dueAt).toBe('2099-02-02T18:30:00.000Z');
    await call('post', `/cards/${c.id}/suspend`, 'c-5');
    expect((await call('post', `/cards/${c.id}/reschedule`, 'c-5', { date: '2099-02-03' })).status).toBe(409);
    expect((await call('post', `/cards/${c.id}/reschedule`, 'c-5', { date: 'nope' })).status).toBe(400);
  });

  it("bulk: suspends, tags, reschedules and deletes, skipping cards that are not the caller's", async () => {
    const mine = [await mk('c-6'), await mk('c-6')];
    const theirs = await mk('c-7');
    const r = await call('post', '/cards/bulk', 'c-6', { action: 'suspend', ids: [...mine.map((c) => c.id), theirs.id] });
    expect(r.body).toEqual({ updated: 2, skipped: 1 });
    expect((await call('get', `/cards/${theirs.id}`, 'c-7')).body.card.state).toBe('new'); // untouched
    await call('post', '/cards/bulk', 'c-6', { action: 'unsuspend', ids: mine.map((c) => c.id) });
    expect((await call('post', '/cards/bulk', 'c-6', { action: 'tag', ids: mine.map((c) => c.id), tag: 'weak' })).body.updated).toBe(2);
    expect((await call('get', `/cards/${mine[0].id}`, 'c-6')).body.card.tags).toEqual(['weak']);
    expect((await call('post', '/cards/bulk', 'c-6', { action: 'reschedule', ids: [mine[0].id], date: '2099-03-01' })).body.updated).toBe(1);
    expect((await call('post', '/cards/bulk', 'c-6', { action: 'delete', ids: mine.map((c) => c.id) })).body.updated).toBe(2);
    expect((await call('post', '/cards/bulk', 'c-6', { action: 'nuke', ids: [mine[0].id] })).status).toBe(400);
    expect((await call('post', '/cards/bulk', 'c-6', { action: 'delete', ids: [] })).status).toBe(400);
  });

  it('isolation: another user gets 404 on every card route and sees nothing in lists', async () => {
    const c = await mk('iso-a');
    for (const [m, p, b] of [
      ['get', `/cards/${c.id}`],
      ['patch', `/cards/${c.id}`, { front: 'hack' }],
      ['delete', `/cards/${c.id}`],
      ['post', `/cards/${c.id}/suspend`],
      ['post', `/cards/${c.id}/archive`],
      ['post', `/cards/${c.id}/reschedule`, { date: '2099-01-01' }],
    ] as const)
      expect((await call(m, p, 'iso-b', b as object | undefined)).status).toBe(404);
    expect(await ids('iso-b')).toEqual([]);
    expect((await call('get', `/cards/${c.id}`, 'iso-a')).body.card.front).toBe(c.front); // never changed
    expect((await call('get', '/cards/not-a-uuid', 'iso-a')).status).toBe(404);
  });

  it('402 when revision.basic is off for the plan', async () => {
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(planEntitlements).set({ enabled: false }).where(eq(planEntitlements.planId, free.id));
    try {
      expect((await call('get', '/cards', 'c-8')).status).toBe(402);
    } finally {
      await db.update(planEntitlements).set({ enabled: true }).where(eq(planEntitlements.planId, free.id));
    }
  });

  it('keeps the schedule row in step: deleting a card keeps no due card in lists', async () => {
    const c = await mk('c-9');
    const [u] = await db.select().from(users).where(eq(users.authSubject, 'c-9'));
    expect((await db.select().from(cardSchedule).where(eq(cardSchedule.userId, u.id))).length).toBeGreaterThan(0);
    await call('delete', `/cards/${c.id}`, 'c-9');
    expect(await ids('c-9', '?due=today')).toEqual([]);
  });
});
