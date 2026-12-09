import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { addArticle, caller } from '../affairs/affairs-test-helpers';
import type { Db } from '../db/db.module';
import { articles, noteSources } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { SourcesService } from './sources.service';

jest.setTimeout(60000);
const Q1 = 'The Finance Commission recommends transfers to states.';
const Q2 = 'Federal sharing of taxes is a constitutional design.';

describe('save passage to notes', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let call: ReturnType<typeof caller>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    call = caller(app);
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
  });
  afterAll(() => close());
  const passage = (sourceId: string, blockId: string, quote: string, extra: object = {}) => ({ sourceType: 'article', sourceId, mode: 'passage', anchor: { blockId, start: 0, end: quote.length }, quote, ...extra });
  const docText = (n: { doc: { content: unknown[] } }) => JSON.stringify(n.doc);

  it('creates a source_excerpt note with the exact quote, attribution and snapshot; same passage again is a duplicate', async () => {
    const id = await addArticle(db, { slug: 'prelims-polity' });
    const r = await call('post', '/notes/from-source', 's-1', passage(id, 'b1', Q1));
    expect(r.status).toBe(201);
    const n = r.body.note;
    expect(n.kind).toBe('source_excerpt');
    expect(docText(n)).toContain(Q1);
    expect(docText(n)).toContain('Source: Finance Commission report');
    expect(n.notebook.name).toBe('Indian Polity');
    expect(n.tags).toEqual(['current-affairs']);
    expect(n.sources).toHaveLength(1);
    expect(n.sources[0]).toMatchObject({ quote: Q1, status: 'ok', snapshot: { title: 'Finance Commission report', isSample: true, url: null } });
    const again = await call('post', '/notes/from-source', 's-1', passage(id, 'b1', Q1));
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.note.id).toBe(n.id);
    expect(await db.select().from(noteSources).where(eq(noteSources.noteId, n.id))).toHaveLength(1);
  });

  it('appends a second passage to an existing note, bumping the version', async () => {
    const id = await addArticle(db);
    const first = (await call('post', '/notes/from-source', 's-2', passage(id, 'b1', Q1))).body.note;
    const r = await call('post', '/notes/from-source', 's-2', passage(id, 'b2', Q2, { target: { noteId: first.id } }));
    expect(r.status).toBe(201);
    expect(r.body.note.id).toBe(first.id);
    expect(r.body.note.version).toBe(first.version + 1);
    expect(r.body.note.sources).toHaveLength(2);
    expect(docText(r.body.note)).toContain(Q1);
    expect(docText(r.body.note)).toContain(Q2);
  });

  it('rejects a quote that is not in the block, and an over-long quote', async () => {
    const id = await addArticle(db);
    const bad = await call('post', '/notes/from-source', 's-3', { ...passage(id, 'b1', Q1), quote: Q1.replace('transfers', 'transfars') });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('quote_not_in_source');
    expect((await call('post', '/notes/from-source', 's-3', { ...passage(id, 'b1', Q1), quote: 'x'.repeat(1600) })).status).toBe(400);
  });

  it('enforces the 1,000 quoted-word cap per note', async () => {
    const long = Array.from({ length: 700 }, () => 'a').join(' ');
    const id = await addArticle(db, { bodyBlocks: [{ id: 'b1', type: 'paragraph', text: long }, { id: 'b2', type: 'paragraph', text: long + ' ' }], bodyText: `${long}\n\n${long}` });
    const first = (await call('post', '/notes/from-source', 's-4', passage(id, 'b1', long))).body.note;
    const r = await call('post', '/notes/from-source', 's-4', passage(id, 'b2', long, { target: { noteId: first.id } }));
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('excerpt_limit');
  });

  it('blocks excerpts of non-redistributable articles but allows a reference', async () => {
    const id = await addArticle(db, { redistributionAllowed: false, bodyBlocks: null, bodyText: null });
    const p = await call('post', '/notes/from-source', 's-5', passage(id, 'b1', Q1));
    expect(p.status).toBe(409);
    expect(p.body.error.code).toBe('excerpt_not_allowed');
    const ref = await call('post', '/notes/from-source', 's-5', { sourceType: 'article', sourceId: id, mode: 'reference' });
    expect(ref.status).toBe(201);
    expect(ref.body.note.sources[0].quote).toBeNull();
  });

  it('a retracted article cannot be saved; existing sources become unavailable', async () => {
    const id = await addArticle(db);
    const note = (await call('post', '/notes/from-source', 's-6', passage(id, 'b1', Q1))).body.note;
    const svc = app.get(SourcesService);
    await svc.markUnavailable(id);
    await db.update(articles).set({ status: 'retracted' }).where(eq(articles.id, id));
    const detail = (await call('get', `/notes/${note.id}`, 's-6')).body.note;
    expect(detail.sources[0]).toMatchObject({ status: 'unavailable', quote: Q1 });
    const r = await call('post', '/notes/from-source', 's-6', passage(id, 'b2', Q2));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('source_unavailable');
  });

  it('a correction marks the source changed, editing the note never alters the quote, and keep restores ok', async () => {
    const id = await addArticle(db);
    const note = (await call('post', '/notes/from-source', 's-7', passage(id, 'b1', Q1))).body.note;
    await app.get(SourcesService).markChanged(id, Q2);
    let d = (await call('get', `/notes/${note.id}`, 's-7')).body.note;
    expect(d.sources[0]).toMatchObject({ status: 'changed', quote: Q1 });
    await call('patch', `/notes/${note.id}`, 's-7', { version: d.version, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'rewritten' }] }] } });
    d = (await call('get', `/notes/${note.id}`, 's-7')).body.note;
    expect(d.sources[0].quote).toBe(Q1);
    expect((await call('post', `/notes/${note.id}/sources/${d.sources[0].id}/keep`, 's-7')).status).toBe(204);
    expect((await call('get', `/notes/${note.id}`, 's-7')).body.note.sources[0].status).toBe('ok');
  });

  it('user B cannot target user A\'s note, and a deleted article row does not break reading', async () => {
    const id = await addArticle(db);
    const note = (await call('post', '/notes/from-source', 's-8a', passage(id, 'b1', Q1))).body.note;
    const r = await call('post', '/notes/from-source', 's-8b', passage(id, 'b2', Q2, { target: { noteId: note.id } }));
    expect(r.status).toBe(404);
    expect((await call('get', `/notes/${note.id}`, 's-8b')).status).toBe(404);
    await db.delete(articles).where(eq(articles.id, id));
    const d = (await call('get', `/notes/${note.id}`, 's-8a')).body.note;
    expect(d.sources[0].snapshot.title).toBe('Finance Commission report');
  });
});
