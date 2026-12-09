import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { articleSyllabusMap, articles, ingestLog, noteSources, notebooks, userNotes, users } from '../db/schema';
import { newId } from '../db/ids';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { signIngest } from './ingest-auth';

jest.setTimeout(60000);
const SECRET = 'e2e-ingest-secret';

describe('ingest api', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET }, ingest: { secret: SECRET, maxBytes: 1048576, markSample: true } },
    }));
    await seedCatalog(db, {} as SeedContext);
  });
  afterAll(() => close());

  const signed = (method: 'post' | 'put' | 'get', path: string, body?: object) => {
    const raw = body ? JSON.stringify(body) : '';
    const t = Math.floor(Date.now() / 1000);
    let r = request(app.getHttpServer())[method](`/api/v1${path}`).set('X-Ingest-Timestamp', String(t)).set('X-Ingest-Signature', signIngest(SECRET, t, raw));
    if (body) r = r.set('Content-Type', 'application/json').send(raw);
    return r;
  };
  const payload = (n: string, over: object = {}) => ({
    source: 'pib',
    sourceArticleId: n,
    url: 'https://example.org/a',
    title: 'Finance Commission and federal transfers',
    publishedAt: '2026-12-09T05:00:00+05:30',
    language: 'en',
    redistributionAllowed: true,
    summary: 'The constitution and Parliament shape transfers.',
    body: { text: 'First paragraph about the Finance Commission.\n\nSecond paragraph on federal sharing.' },
    ...over,
  });

  it('creates an article with blocks, mapping and a sample flag', async () => {
    const res = await signed('post', '/ingest/v1/articles', payload('a1')).expect(201);
    expect(res.body).toMatchObject({ duplicate: false, status: 'published' });
    const [a] = await db.select().from(articles).where(eq(articles.id, res.body.id));
    expect(a.bodyBlocks?.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(a.isSample).toBe(true);
    expect(a.url).toBeNull();
    expect(a.verificationStatus).toBe('platform_sample');
    expect(await db.select().from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, a.id))).not.toHaveLength(0);
  });

  it('is idempotent, also under concurrency', async () => {
    const [x, y] = await Promise.all([signed('post', '/ingest/v1/articles', payload('c1')), signed('post', '/ingest/v1/articles', payload('c1'))]);
    expect([x.status, y.status].sort()).toEqual([200, 201]);
    const again = await signed('post', '/ingest/v1/articles', payload('c1')).expect(200);
    expect(again.body.duplicate).toBe(true);
    expect((await db.select().from(articles).where(eq(articles.sourceArticleId, 'c1')))).toHaveLength(1);
  });

  it('does not store the body when redistribution is not allowed', async () => {
    const res = await signed('post', '/ingest/v1/articles', payload('r1', { redistributionAllowed: false })).expect(201);
    const [a] = await db.select().from(articles).where(eq(articles.id, res.body.id));
    expect(a.bodyBlocks).toBeNull();
    expect(a.bodyText).toBeNull();
    expect(a.brief.length).toBeGreaterThan(0);
  });

  it('rejects non-English, non-https and writes no article', async () => {
    const hi = await signed('post', '/ingest/v1/articles', payload('h1', { language: 'hi' }));
    expect(hi.status).toBe(422);
    expect(hi.body.error.code).toBe('unsupported_language');
    await signed('post', '/ingest/v1/articles', payload('h2', { url: 'http://example.org' })).expect(400);
    expect(await db.select().from(articles).where(eq(articles.sourceArticleId, 'h1'))).toHaveLength(0);
    expect(await db.select().from(articles).where(eq(articles.sourceArticleId, 'h2'))).toHaveLength(0);
  });

  it('needs_review when nothing maps, and ignores unknown hint slugs', async () => {
    const res = await signed('post', '/ingest/v1/articles', payload('n1', { title: 'Cricket final', summary: 'a match', body: { text: 'Runs and wickets.' } })).expect(201);
    expect(res.body.status).toBe('needs_review');
    const h = await signed('post', '/ingest/v1/articles', payload('n2', { hints: { syllabusSlugs: ['prelims-polity', 'bogus'] } })).expect(201);
    expect(h.body.status).toBe('published');
  });

  it('PUT updates in place and keeps an editor mapping', async () => {
    const { body } = await signed('post', '/ingest/v1/articles', payload('u1')).expect(201);
    await db.update(articleSyllabusMap).set({ origin: 'editor', confidence: 1 }).where(eq(articleSyllabusMap.articleId, body.id));
    await signed('put', `/ingest/v1/articles/${body.id}`, { title: 'Corrected title' }).expect(200);
    const [a] = await db.select().from(articles).where(eq(articles.id, body.id));
    expect(a.title).toBe('Corrected title');
    const map = await db.select().from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, body.id));
    expect(map.every((m) => m.origin === 'editor')).toBe(true);
    expect(await db.select().from(articles).where(eq(articles.sourceArticleId, 'u1'))).toHaveLength(1);
  });

  it('a correction marks a note source changed; a retraction marks it unavailable', async () => {
    const { body } = await signed('post', '/ingest/v1/articles', payload('s1')).expect(201);
    const userId = newId();
    await db.insert(users).values({ id: userId, authSubject: `s-${userId}`, email: `${userId}@example.com`, name: 'u' });
    const nb = newId();
    await db.insert(notebooks).values({ id: nb, userId, name: 'N', kind: 'custom' });
    const noteId = newId();
    await db.insert(userNotes).values({ id: noteId, userId, notebookId: nb, title: 't', bodyDoc: { type: 'doc', content: [] } });
    const snapshot = { title: 't', source: 'pib', publishedAt: '2026-12-09T00:00:00Z', url: null, isSample: true };
    await db.insert(noteSources).values({ id: newId(), noteId, sourceId: body.id, anchorHash: 'b1:0:20', quote: 'First paragraph about', snapshot });
    await db.insert(noteSources).values({ id: newId(), noteId, sourceId: body.id, anchorHash: 'b2:0:10', quote: 'Second paragraph', snapshot });
    await signed('put', `/ingest/v1/articles/${body.id}`, { body: { text: 'Second paragraph on federal sharing.' } }).expect(200);
    const st = async () => Object.fromEntries((await db.select().from(noteSources).where(eq(noteSources.sourceId, body.id))).map((r) => [r.anchorHash, r.status]));
    expect(await st()).toEqual({ 'b1:0:20': 'changed', 'b2:0:10': 'ok' });
    await signed('post', `/ingest/v1/articles/${body.id}/retract`, { reason: 'withdrawn' }).expect(200);
    await signed('post', `/ingest/v1/articles/${body.id}/retract`, { reason: 'withdrawn' }).expect(200);
    expect(await st()).toEqual({ 'b1:0:20': 'unavailable', 'b2:0:10': 'unavailable' });
    const [a] = await db.select().from(articles).where(eq(articles.id, body.id));
    expect(a.status).toBe('retracted');
  });

  it('health reports counts and needs a signature', async () => {
    const res = await signed('get', '/ingest/v1/health').expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.receivedLast24h).toBeGreaterThan(0);
    await request(app.getHttpServer()).get('/api/v1/ingest/v1/health').expect(401);
    expect((await db.select().from(ingestLog)).length).toBeGreaterThan(0);
  });
});
