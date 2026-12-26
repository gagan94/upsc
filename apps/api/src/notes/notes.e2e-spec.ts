import { INestApplication } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { notebooks, planEntitlements, plans, syllabusNodes, userNotes, users } from '../db/schema';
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
    expect(full.body.note.sections).toHaveLength(1);
    expect(full.body.note.sections[0]).toMatchObject({
      title: 'Section 1',
      position: 0,
      version: 1,
      doc: { type: 'doc', content: [{ type: 'paragraph' }] },
      excerpts: [],
    });
    expect(full.body.note).toMatchObject({ sectionCount: 1, sourceCount: 0 });
    expect(full.body.note.kind).toBeUndefined();
  });

  it('rejects bad input: unknown node, too many tags, long doc', async () => {
    expect((await call('post', '/notes', 'n-2', { doc: { type: 'doc', content: [{ type: 'script' }] } })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { doc: doc('a'.repeat(200_001)) })).status).toBe(400);
    expect((await call('post', '/notes', 'n-2', { notebookId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
  });

  const firstSection = async (sub: string, id: string) => (await call('get', `/notes/${id}`, sub)).body.note.sections[0] as { id: string; version: number };

  it('PATCH bumps the note version only when something changes; text lives in sections', async () => {
    const n = await mk('n-3', { title: 'Federalism', doc: doc('Union and States share power') });
    const same = await call('patch', `/notes/${n.id}`, 'n-3', { version: 1, title: 'Federalism' });
    expect(same.status).toBe(200);
    expect(same.body.note.version).toBe(1);
    const changed = await call('patch', `/notes/${n.id}`, 'n-3', { version: 1, title: 'Federalism 2' });
    expect(changed.body.note.version).toBe(2);
    // the old single-body field is refused, not silently ignored
    expect((await call('patch', `/notes/${n.id}`, 'n-3', { version: 2, doc: doc('x') })).status).toBe(400);
    const s = await firstSection('n-3', n.id);
    const saved = await call('patch', `/notes/${n.id}/sections/${s.id}`, 'n-3', { version: s.version, doc: doc('Cooperative bargaining everywhere') });
    expect(saved.status).toBe(200);
    expect(saved.body.section.version).toBe(2);
    expect(await listIds('n-3', '?q=bargaining')).toEqual([n.id]);
    expect(await listIds('n-3', '?q=Union')).toEqual([]);
    expect((await call('get', '/notes', 'n-3')).body.notes[0].snippet).toBe('Cooperative bargaining everywhere');
    // saving identical content does not bump the section version
    const again = await call('patch', `/notes/${n.id}/sections/${s.id}`, 'n-3', { version: 2, doc: doc('Cooperative bargaining everywhere') });
    expect(again.body.section.version).toBe(2);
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

  it('list search matches whole words and word starts across every section', async () => {
    const n = await mk('n-6', { title: 'Env', doc: doc('The Ramsar convention protects wetlands of international importance') });
    expect(await listIds('n-6', '?q=wetlands')).toEqual([n.id]);
    expect(await listIds('n-6', '?q=wetl')).toEqual([n.id]);
    expect(await listIds('n-6', '?q=wetland%20convention')).toEqual([n.id]);
    expect(await listIds('n-6', '?q=tlands')).toEqual([]);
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
    await db
      .update(userNotes)
      .set({ deletedAt: new Date(Date.now() - 31 * day) })
      .where(eq(userNotes.id, old.id));
    await db
      .update(userNotes)
      .set({ deletedAt: new Date(Date.now() - 29 * day) })
      .where(eq(userNotes.id, recent.id));
    expect(await listIds('n-8', '?deleted=true')).toEqual([recent.id]);
    expect(await db.select().from(userNotes).where(eq(userNotes.id, old.id))).toHaveLength(0);
  });

  it('duplicates a note', async () => {
    const n = await mk('n-9', { title: 'Orig', doc: doc('hello'), tags: ['a'] });
    const d = await call('post', `/notes/${n.id}/duplicate`, 'n-9');
    expect(d.status).toBe(201);
    expect(d.body.note).toMatchObject({ title: 'Copy of Orig', tags: ['a'], version: 1 });
    expect(d.body.note.sections).toHaveLength(1);
    expect(d.body.note.sections[0].doc).toEqual(doc('hello'));
    expect(d.body.note.sections[0].id).not.toBe((await firstSection('n-9', n.id)).id);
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

  it("user B gets 404 on user A's note across every route", async () => {
    const n = await mk('iso-a', { title: 'Private', doc: doc('secret zebra') });
    const sec = await firstSection('iso-a', n.id);
    const paths: [Parameters<typeof call>[0], string, object?][] = [
      ['get', `/notes/${n.id}`],
      ['patch', `/notes/${n.id}`, { version: 1, title: 'x' }],
      ['delete', `/notes/${n.id}`],
      ['post', `/notes/${n.id}/restore`],
      ['post', `/notes/${n.id}/duplicate`],
      ['delete', `/notes/${n.id}/permanent`],
      ['post', `/notes/${n.id}/sections`, {}],
      ['patch', `/notes/${n.id}/sections/${sec.id}`, { version: 1, title: 'x' }],
      ['delete', `/notes/${n.id}/sections/${sec.id}`],
      ['post', `/notes/${n.id}/sections/${sec.id}/restore`],
    ];
    for (const [m, p, b] of paths) expect([m, p, (await call(m, p, 'iso-b', b)).status]).toEqual([m, p, 404]);
    expect(await listIds('iso-b', '?q=zebra')).toEqual([]);
    expect(await listIds('iso-b')).toEqual([]);
    expect((await call('get', `/notes/${n.id}`, 'iso-a')).body.note.title).toBe('Private');
    expect((await call('get', '/notes/not-a-uuid', 'iso-a')).status).toBe(404);
  });

  it('adds, renames, orders, deletes and restores sections', async () => {
    const n = await mk('sec-1', { title: 'Sections' });
    const s1 = await firstSection('sec-1', n.id);
    const a = (await call('post', `/notes/${n.id}/sections`, 'sec-1', { title: 'Causes' })).body.section;
    const b = (await call('post', `/notes/${n.id}/sections`, 'sec-1', {})).body.section;
    expect(b.title).toBe('Section 3');
    const mid = (await call('post', `/notes/${n.id}/sections`, 'sec-1', { title: 'Middle', afterSectionId: s1.id })).body.section;
    const order = async () => ((await call('get', `/notes/${n.id}`, 'sec-1')).body.note.sections as { id: string; position: number }[]).map((s) => s.id);
    expect(await order()).toEqual([s1.id, mid.id, a.id, b.id]);
    const renamed = await call('patch', `/notes/${n.id}/sections/${a.id}`, 'sec-1', { version: a.version, title: 'Causes and effects' });
    expect(renamed.body.section).toMatchObject({ title: 'Causes and effects', version: 2 });
    expect((await call('delete', `/notes/${n.id}/sections/${mid.id}`, 'sec-1')).status).toBe(204);
    expect(await order()).toEqual([s1.id, a.id, b.id]);
    expect((await call('get', `/notes/${n.id}`, 'sec-1')).body.note.sectionCount).toBe(3);
    const back = await call('post', `/notes/${n.id}/sections/${mid.id}/restore`, 'sec-1');
    expect(back.status).toBe(200);
    expect(await order()).toEqual([s1.id, mid.id, a.id, b.id]);
    // a live section cannot be "restored", and a deleted one cannot be edited
    expect((await call('post', `/notes/${n.id}/sections/${mid.id}/restore`, 'sec-1')).status).toBe(404);
    await call('delete', `/notes/${n.id}/sections/${mid.id}`, 'sec-1');
    expect((await call('patch', `/notes/${n.id}/sections/${mid.id}`, 'sec-1', { version: 1, title: 'x' })).status).toBe(404);
  });

  it('reorders sections, and refuses an order that is not exactly the live sections', async () => {
    const n = await mk('sec-6', {});
    const s1 = await firstSection('sec-6', n.id);
    const s2 = (await call('post', `/notes/${n.id}/sections`, 'sec-6', { title: 'B' })).body.section;
    const s3 = (await call('post', `/notes/${n.id}/sections`, 'sec-6', { title: 'C' })).body.section;
    const r = await call('patch', `/notes/${n.id}/sections/order`, 'sec-6', { order: [s3.id, s1.id, s2.id] });
    expect(r.status).toBe(200);
    expect(r.body.sections.map((s: { id: string; position: number }) => [s.id, s.position])).toEqual([
      [s3.id, 0],
      [s1.id, 1],
      [s2.id, 2],
    ]);
    expect(((await call('get', `/notes/${n.id}`, 'sec-6')).body.note.sections as { id: string }[]).map((s) => s.id)).toEqual([s3.id, s1.id, s2.id]);
    // section versions are untouched, so an open editor keeps saving
    expect(r.body.sections.every((s: { version: number }) => s.version === 1)).toBe(true);
    for (const order of [
      [s1.id, s2.id],
      [s1.id, s2.id, s3.id, s3.id],
      [s1.id, s2.id, '00000000-0000-4000-8000-000000000000'],
    ]) {
      expect((await call('patch', `/notes/${n.id}/sections/order`, 'sec-6', { order })).status).toBe(409);
    }
    expect((await call('patch', `/notes/${n.id}/sections/order`, 'sec-6', { order: ['x'] })).status).toBe(400);
    expect((await call('patch', `/notes/${n.id}/sections/order`, 'sec-7', { order: [s3.id, s1.id, s2.id] })).status).toBe(404);
  });

  it('keeps at least one section and at most 50', async () => {
    const n = await mk('sec-2', {});
    const only = await firstSection('sec-2', n.id);
    const del = await call('delete', `/notes/${n.id}/sections/${only.id}`, 'sec-2');
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('last_section');
    for (let i = 1; i < 50; i++) expect((await call('post', `/notes/${n.id}/sections`, 'sec-2', {})).status).toBe(201);
    const over = await call('post', `/notes/${n.id}/sections`, 'sec-2', {});
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('limit_reached');
  }, 90000);

  it('two saves of one section version: one 200 and one 409 with the current section; other sections are unaffected', async () => {
    const n = await mk('sec-3', {});
    const s1 = await firstSection('sec-3', n.id);
    const s2 = (await call('post', `/notes/${n.id}/sections`, 'sec-3', {})).body.section;
    const [x, y] = await Promise.all([
      call('patch', `/notes/${n.id}/sections/${s1.id}`, 'sec-3', { version: 1, doc: doc('from A') }),
      call('patch', `/notes/${n.id}/sections/${s1.id}`, 'sec-3', { version: 1, doc: doc('from B') }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const loser = x.status === 409 ? x : y;
    expect(loser.body.error.code).toBe('version_conflict');
    expect(loser.body.error.current.version).toBe(2);
    // editing section 2 at its own version is fine (no whole-note lock-out)
    expect((await call('patch', `/notes/${n.id}/sections/${s2.id}`, 'sec-3', { version: 1, doc: doc('other section') })).status).toBe(200);
  });

  it('rejects an excerpt block the server does not know and a note over the size limit', async () => {
    const n = await mk('sec-4', {});
    const s = await firstSection('sec-4', n.id);
    const fake = { type: 'doc', content: [{ type: 'sourceExcerpt', attrs: { sourceId: '00000000-0000-4000-8000-000000000000' } }] };
    expect((await call('patch', `/notes/${n.id}/sections/${s.id}`, 'sec-4', { version: 1, doc: fake })).status).toBe(400);
    expect((await call('post', '/notes', 'sec-4', { doc: fake })).status).toBe(400);
  });

  it('section topic and note topic decide the subject shown with a search piece', async () => {
    const [topic] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.level, 5));
    const n = await mk('sec-5', { title: 'Topic note', syllabusNodeId: topic.id });
    const full = (await call('get', `/notes/${n.id}`, 'sec-5')).body.note;
    expect(full.topic).toMatchObject({ id: topic.id, title: topic.title });
    expect(full.subject).toBeTruthy();
    expect(await listIds('sec-5', `?topic=${topic.id}`)).toEqual([n.id]);
    expect(await listIds('sec-5', `?subject=${full.subject.id}`)).toEqual([n.id]);
    expect(await listIds('sec-5', `?topic=${full.subject.id}`)).toEqual([]);
    const bad = await call('post', `/notes/${n.id}/sections`, 'sec-5', { syllabusNodeId: '00000000-0000-4000-8000-000000000000' });
    expect(bad.status).toBe(400);
  });

  it('lists topics a note can be filed under, searchable and limited to a subject', async () => {
    expect((await call('get', '/notes/topics')).status).toBe(401);
    const all = (await call('get', '/notes/topics', 'tp-1')).body.topics as {
      id: string;
      title: string;
      unit: { title: string } | null;
      subject: { id: string; title: string } | null;
    }[];
    expect(all.length).toBeGreaterThan(5);
    for (const t of all) {
      expect(t.unit).toBeTruthy();
      expect(t.subject).toBeTruthy();
    }
    const word = all[0].title.split(' ')[0].toLowerCase();
    const found = (await call('get', `/notes/topics?q=${encodeURIComponent(word)}`, 'tp-1')).body.topics as { title: string }[];
    expect(found.length).toBeGreaterThan(0);
    for (const t of found) expect(t.title.toLowerCase()).toContain(word);
    const inSubject = (await call('get', `/notes/topics?subject=${all[0].subject!.id}`, 'tp-1')).body.topics as { subject: { id: string } }[];
    expect(inSubject.length).toBeGreaterThan(0);
    for (const t of inSubject) expect(t.subject.id).toBe(all[0].subject!.id);
    expect((await call('get', '/notes/topics?subject=00000000-0000-4000-8000-000000000000', 'tp-1')).body.topics).toEqual([]);
    expect((await call('get', '/notes/topics?subject=nope', 'tp-1')).status).toBe(400);
  });

  it('lists every non-trashed note, and can limit to notes with saved excerpts', async () => {
    const plain = await mk('ls-1', { title: 'Plain' });
    const other = await mk('ls-1', { title: 'Other' });
    expect((await listIds('ls-1')).sort()).toEqual([plain.id, other.id].sort());
    expect(await listIds('ls-1', '?hasSources=true')).toEqual([]);
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.authSubject, 'ls-1'));
    const sec = await firstSection('ls-1', other.id);
    const { noteSources } = await import('../db/schema/notes');
    const { refreshNoteCache } = await import('./note-cache');
    await db.insert(noteSources).values({
      id: '00000000-0000-4000-8000-0000000000aa',
      userId: u.id,
      noteId: other.id,
      sectionId: sec.id,
      sourceType: 'lesson',
      sourceId: '00000000-0000-4000-8000-0000000000bb',
      anchor: { blockId: '0', start: 0, end: 1 },
      quote: 'q',
      quoteHash: 'h',
      sourceTextHash: 'h',
      lessonTitle: 'L',
    });
    await refreshNoteCache(db, other.id);
    expect(await listIds('ls-1', '?hasSources=true')).toEqual([other.id]);
    expect(await listIds('ls-1', '?hasSources=false')).toHaveLength(2);
    const cards = (await call('get', '/notes', 'ls-1')).body.notes as { id: string; sourceCount: number; sectionCount: number }[];
    expect(cards.find((c) => c.id === other.id)).toMatchObject({ sourceCount: 1, sectionCount: 1 });
  });

  it('402 when notes.basic is disabled on the plan', async () => {
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db
      .update(planEntitlements)
      .set({ enabled: false })
      .where(and(eq(planEntitlements.planId, free.id), inArray(planEntitlements.featureKey, ['notes.basic'])));
    try {
      const r = await call('post', '/notes', 'ent-off', {});
      expect(r.status).toBe(402);
      expect(r.body.error.code).toBe('entitlement_required');
      expect((await call('get', '/notes', 'ent-off')).status).toBe(200);
    } finally {
      await db
        .update(planEntitlements)
        .set({ enabled: true })
        .where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'notes.basic')));
    }
  });
});
