import { INestApplication } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { notebooks, planEntitlements, plans, userNotes, users } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';

jest.setTimeout(60000);

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...texts: string[]) => ({ type: 'doc', content: texts.map(para) });

describe('notes api', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const mk = async (sub: string, body: object = {}) => {
    const r = await call('post', '/notes', sub, body);
    expect(r.status).toBe(201);
    return r.body.note as { id: string; version: number; title: string; notebook: { id: string; name: string }; tags: string[] };
  };
  const listIds = async (sub: string, qs = '') => ((await call('get', `/notes${qs}`, sub)).body.notes as { id: string }[]).map((n) => n.id);
  const userId = async (sub: string) => (await db.select().from(users).where(eq(users.authSubject, sub)))[0].id;

  it('401 when unauthenticated', async () => {
    expect((await call('get', '/notes')).status).toBe(401);
    expect((await call('post', '/notes', undefined, {})).status).toBe(401);
    expect((await call('get', '/notebooks')).status).toBe(401);
  });

  it('creates the 6 subject + 2 system notebooks once per user', async () => {
    const first = await call('get', '/notebooks', 'nb-1');
    expect(first.status).toBe(200);
    const names = (first.body.notebooks as { name: string }[]).map((n) => n.name);
    expect(names).toEqual(['Indian Polity', 'History', 'Geography', 'Economy', 'Environment', 'Science & Technology', 'Mains enrichment', 'Unfiled']);
    await call('get', '/notebooks', 'nb-1');
    const uid = await userId('nb-1');
    expect(await db.select().from(notebooks).where(eq(notebooks.userId, uid))).toHaveLength(8);
    // another user gets their own set
    expect((await call('get', '/notebooks', 'nb-2')).body.notebooks).toHaveLength(8);
  });

  it('manages custom notebooks only', async () => {
    const created = await call('post', '/notebooks', 'nb-3', { name: 'Ethics' });
    expect(created.status).toBe(201);
    expect((await call('post', '/notebooks', 'nb-3', { name: 'Ethics' })).status).toBe(409);
    const renamed = await call('patch', `/notebooks/${created.body.notebook.id}`, 'nb-3', { name: 'Ethics case studies' });
    expect(renamed.body.notebook.name).toBe('Ethics case studies');
    const books = (await call('get', '/notebooks', 'nb-3')).body.notebooks as { id: string; kind: string; name: string }[];
    const polity = books.find((b) => b.name === 'Indian Polity')!;
    expect((await call('delete', `/notebooks/${polity.id}`, 'nb-3')).status).toBe(409);
    expect((await call('patch', `/notebooks/${polity.id}`, 'nb-3', { name: 'x' })).status).toBe(409);
    expect((await call('post', '/notebooks', 'nb-3', { name: '' })).status).toBe(400);
    // user B cannot touch it
    expect((await call('patch', `/notebooks/${created.body.notebook.id}`, 'nb-4', { name: 'z' })).status).toBe(404);
    expect((await call('delete', `/notebooks/${created.body.notebook.id}`, 'nb-4')).status).toBe(404);
  });

  it('deleting a custom notebook moves its notes (even trashed ones) to Unfiled', async () => {
    const nb = (await call('post', '/notebooks', 'nb-5', { name: 'Temp' })).body.notebook;
    const live = await mk('nb-5', { title: 'live', notebookId: nb.id });
    const gone = await mk('nb-5', { title: 'trashed', notebookId: nb.id });
    expect((await call('delete', `/notes/${gone.id}`, 'nb-5')).status).toBe(204);
    expect((await call('delete', `/notebooks/${nb.id}`, 'nb-5')).status).toBe(204);
    expect((await call('get', `/notes/${live.id}`, 'nb-5')).body.note.notebook.name).toBe('Unfiled');
    const restored = await call('post', `/notes/${gone.id}/restore`, 'nb-5');
    expect(restored.status).toBe(200);
    expect(restored.body.note.notebook.name).toBe('Unfiled');
  });

  it('creates a note with defaults in Unfiled', async () => {
    const n = await mk('n-1');
    expect(n).toMatchObject({ title: 'Untitled note', version: 1, tags: [] });
    expect(n.notebook.name).toBe('Unfiled');
    const full = await call('get', `/notes/${n.id}`, 'n-1');
    expect(full.body.note.doc).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('rejects bad input: unknown node, too many tags, long doc', async () => {
    expect((await call('post', '/notes', 'n-2', { doc: { type: 'doc', content: [{ type: 'script' }] } })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { doc: doc('a'.repeat(200_001)) })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { notebookId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
  });

  it('PATCH bumps the version only when something changes and keeps body_text in step', async () => {
    const n = await mk('n-3', { title: 'Federalism', doc: doc('Union and States share power') });
    const same = await call('patch', `/notes/${n.id}`, 'n-3', { version: 1, title: 'Federalism', doc: doc('Union and States share power') });
    expect(same.status).toBe(200);
    expect(same.body.note.version).toBe(1);
    const changed = await call('patch', `/notes/${n.id}`, 'n-3', { version: 1, doc: doc('Cooperative bargaining everywhere') });
    expect(changed.body.note.version).toBe(2);
    expect(await listIds('n-3', '?q=bargaining')).toEqual([n.id]);
    expect(await listIds('n-3', '?q=Union')).toEqual([]);
    const row = (await db.select().from(userNotes).where(eq(userNotes.id, n.id)))[0];
    expect(row.bodyText).toBe('Cooperative bargaining everywhere');
  });

  it('two saves of the same version: one 200, one 409 carrying the current note', async () => {
    const n = await mk('n-4', { title: 'Race' });
    const [a, b] = await Promise.all([
      call('patch', `/notes/${n.id}`, 'n-4', { version: 1, title: 'From tab A' }),
      call('patch', `/notes/${n.id}`, 'n-4', { version: 1, title: 'From tab B' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('version_conflict');
    expect(loser.body.error.current.version).toBe(2);
    const final = (await call('get', `/notes/${n.id}`, 'n-4')).body.note;
    expect(final.title).toBe(a.status === 200 ? 'From tab A' : 'From tab B');
    // a stale version later also conflicts
    expect((await call('patch', `/notes/${n.id}`, 'n-4', { version: 1, title: 'late' })).status).toBe(409);
    expect((await call('patch', `/notes/${n.id}`, 'n-4', { title: 'no version' })).status).toBe(400);
  });

  it('filters by notebook, tag and sorts by title', async () => {
    const books = (await call('get', '/notebooks', 'n-5')).body.notebooks as { id: string; name: string }[];
    const polity = books.find((b) => b.name === 'Indian Polity')!;
    const b = await mk('n-5', { title: 'banana', tags: ['x'], notebookId: polity.id });
    const a = await mk('n-5', { title: 'Apple', tags: ['x', 'y'] });
    expect(await listIds('n-5', `?notebook=${polity.id}`)).toEqual([b.id]);
    expect(await listIds('n-5', '?tag=y')).toEqual([a.id]);
    expect(await listIds('n-5', '?sort=title')).toEqual([a.id, b.id]);
    const page1 = await call('get', '/notes?limit=1&sort=title', 'n-5');
    expect(page1.body.nextCursor).toBe('1');
    const page2 = await call('get', '/notes?limit=1&sort=title&cursor=1', 'n-5');
    expect(page2.body.notes[0].id).toBe(b.id);
    expect(page2.body.nextCursor).toBeNull();
  });

  it('search snippet uses markers and no HTML', async () => {
    const n = await mk('n-6', { title: 'Env', doc: doc('The Ramsar convention protects wetlands of international importance') });
    const r = await call('get', '/notes?q=wetlands', 'n-6');
    expect(r.body.notes[0].id).toBe(n.id);
    expect(r.body.notes[0].snippet).toContain('<<wetlands>>');
    expect(r.body.notes[0].snippet).not.toContain('<b>');
  });

  it('delete → trash → restore; permanent delete only from trash', async () => {
    const n = await mk('n-7', { title: 'Trash me' });
    expect((await call('delete', `/notes/${n.id}/permanent`, 'n-7')).status).toBe(409);
    expect((await call('delete', `/notes/${n.id}`, 'n-7')).status).toBe(204);
    expect(await listIds('n-7')).toEqual([]);
    expect(await listIds('n-7', '?deleted=true')).toEqual([n.id]);
    expect((await call('patch', `/notes/${n.id}`, 'n-7', { version: 1, title: 'x' })).status).toBe(404);
    expect((await call('post', `/notes/${n.id}/restore`, 'n-7')).status).toBe(200);
    expect(await listIds('n-7')).toEqual([n.id]);
    expect((await call('post', `/notes/${n.id}/restore`, 'n-7')).status).toBe(404);
    await call('delete', `/notes/${n.id}`, 'n-7');
    expect((await call('delete', `/notes/${n.id}/permanent`, 'n-7')).status).toBe(204);
    expect((await call('get', `/notes/${n.id}`, 'n-7')).status).toBe(404);
  });

  it('purges notes deleted over 30 days ago when the trash loads, keeping newer ones', async () => {
    const old = await mk('n-8', { title: 'old' });
    const recent = await mk('n-8', { title: 'recent' });
    await call('delete', `/notes/${old.id}`, 'n-8');
    await call('delete', `/notes/${recent.id}`, 'n-8');
    const day = 86_400_000;
    await db.update(userNotes).set({ deletedAt: new Date(Date.now() - 31 * day) }).where(eq(userNotes.id, old.id));
    await db.update(userNotes).set({ deletedAt: new Date(Date.now() - 29 * day) }).where(eq(userNotes.id, recent.id));
    expect(await listIds('n-8', '?deleted=true')).toEqual([recent.id]);
    expect(await db.select().from(userNotes).where(eq(userNotes.id, old.id))).toHaveLength(0);
  });

  it('duplicates a note', async () => {
    const n = await mk('n-9', { title: 'Orig', doc: doc('hello'), tags: ['a'] });
    const d = await call('post', `/notes/${n.id}/duplicate`, 'n-9');
    expect(d.status).toBe(201);
    expect(d.body.note).toMatchObject({ title: 'Copy of Orig', tags: ['a'], version: 1 });
    expect(d.body.note.doc).toEqual(doc('hello'));
  });

  it('bulk move / tag / delete work and a foreign id fails the whole call', async () => {
    const books = (await call('get', '/notebooks', 'n-10')).body.notebooks as { id: string; name: string }[];
    const eco = books.find((b) => b.name === 'Economy')!;
    const a = await mk('n-10', { title: 'a' });
    const b = await mk('n-10', { title: 'b' });
    expect((await call('post', '/notes/bulk', 'n-10', { action: 'move', ids: [a.id, b.id], notebookId: eco.id })).body.updated).toBe(2);
    expect(await listIds('n-10', `?notebook=${eco.id}`)).toHaveLength(2);
    await call('post', '/notes/bulk', 'n-10', { action: 'tag', ids: [a.id, b.id], tag: 'revise' });
    expect(await listIds('n-10', '?tag=revise')).toHaveLength(2);
    // another user's note
    const other = await mk('n-11', { title: 'theirs' });
    const bad = await call('post', '/notes/bulk', 'n-10', { action: 'delete', ids: [a.id, other.id] });
    expect(bad.status).toBe(404);
    expect(await listIds('n-10')).toHaveLength(2);
    expect((await call('post', '/notes/bulk', 'n-10', { action: 'delete', ids: [a.id, b.id] })).body.updated).toBe(2);
    expect(await listIds('n-10')).toEqual([]);
    expect((await call('post', '/notes/bulk', 'n-10', { action: 'delete', ids: [] })).status).toBe(400);
  });

  it('user B gets 404 on user A\'s note across every route', async () => {
    const n = await mk('iso-a', { title: 'Private', doc: doc('secret zebra') });
    const paths: [Parameters<typeof call>[0], string, object?][] = [
      ['get', `/notes/${n.id}`],
      ['patch', `/notes/${n.id}`, { version: 1, title: 'x' }],
      ['delete', `/notes/${n.id}`],
      ['post', `/notes/${n.id}/restore`],
      ['post', `/notes/${n.id}/duplicate`],
      ['delete', `/notes/${n.id}/permanent`],
    ];
    for (const [m, p, b] of paths) expect([m, p, (await call(m, p, 'iso-b', b)).status]).toEqual([m, p, 404]);
    expect(await listIds('iso-b', '?q=zebra')).toEqual([]);
    expect(await listIds('iso-b')).toEqual([]);
    expect((await call('get', `/notes/${n.id}`, 'iso-a')).body.note.title).toBe('Private');
    expect((await call('get', '/notes/not-a-uuid', 'iso-a')).status).toBe(404);
  });

  it('402 when notes.basic is disabled on the plan', async () => {
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(planEntitlements).set({ enabled: false }).where(and(eq(planEntitlements.planId, free.id), inArray(planEntitlements.featureKey, ['notes.basic'])));
    try {
      const r = await call('post', '/notes', 'ent-off', {});
      expect(r.status).toBe(402);
      expect(r.body.error.code).toBe('entitlement_required');
      expect((await call('get', '/notes', 'ent-off')).status).toBe(200);
    } finally {
      await db.update(planEntitlements).set({ enabled: true }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'notes.basic')));
    }
  });
});
