import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { articleAnalysis, articleReports, articles, userArticleState } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { addArticle, caller, setState, userIdOf } from './affairs-test-helpers';

jest.setTimeout(60000);
const ist = (iso: string) => new Date(`${iso}+05:30`);
const Q1 = 'The Finance Commission recommends transfers to states.';

describe('affairs reader state', () => {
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
  const hl = (blockId = 'b1', start = 0, end = Q1.length, quote = Q1) => ({ blockId, start, end, quote });

  it('detail returns blocks, analysis, syllabus and only the caller\'s state', async () => {
    const id = await addArticle(db, { slug: 'prelims-polity', publishedAt: ist('2026-08-01T10:00:00') });
    await db.insert(articleAnalysis).values({ articleId: id, prelimsPoints: ['p1'], mainsAngles: ['m1'], overview: 'ov' });
    await call('get', '/affairs/articles', 'd-a');
    await call('get', '/affairs/articles', 'd-b');
    await setState(db, await userIdOf(db, 'd-a'), id, { readAt: new Date(), lastPosition: 0.4 });
    const a = (await call('get', `/affairs/articles/${id}`, 'd-a')).body.article;
    expect(a.blocks.map((b: { id: string }) => b.id)).toEqual(['b1', 'b2']);
    expect(a.analysis).toEqual({ overview: 'ov', prelimsPoints: ['p1'], mainsAngles: ['m1'] });
    expect(a.syllabus[0]).toMatchObject({ title: 'Indian Polity', origin: 'rule' });
    expect(a.url).toBeNull();
    expect(a.state.lastPosition).toBe(0.4);
    expect((await call('get', `/affairs/articles/${id}`, 'd-b')).body.article.state.readAt).toBeNull();
  });

  it('hides the body when redistribution is not allowed', async () => {
    const id = await addArticle(db, { redistributionAllowed: false, bodyBlocks: null, bodyText: null, isSample: false, url: 'https://example.org/x' });
    const a = (await call('get', `/affairs/articles/${id}`, 'r-1')).body.article;
    expect(a).toMatchObject({ blocks: null, bodyAvailable: false, url: 'https://example.org/x' });
    expect(a.brief.length).toBeGreaterThan(0);
  });

  it('read keeps the first read_at; unread clears; bookmark round-trips through saved', async () => {
    const id = await addArticle(db);
    await call('post', `/affairs/articles/${id}/read`, 'rb-1', { position: 0.5 });
    const uid = await userIdOf(db, 'rb-1');
    const first = (await db.select().from(userArticleState).where(eq(userArticleState.userId, uid)))[0].readAt!;
    await new Promise((r) => setTimeout(r, 20));
    expect((await call('post', `/affairs/articles/${id}/read`, 'rb-1')).status).toBe(204);
    expect((await db.select().from(userArticleState).where(eq(userArticleState.userId, uid)))[0].readAt!.getTime()).toBe(first.getTime());
    await call('post', `/affairs/articles/${id}/unread`, 'rb-1');
    expect((await db.select().from(userArticleState).where(eq(userArticleState.userId, uid)))[0].readAt).toBeNull();
    await call('post', `/affairs/articles/${id}/bookmark`, 'rb-1');
    expect((await call('get', '/affairs/articles?tab=saved', 'rb-1')).body.articles.map((x: { id: string }) => x.id)).toEqual([id]);
    await call('post', `/affairs/articles/${id}/unbookmark`, 'rb-1');
    expect((await call('get', '/affairs/articles?tab=saved', 'rb-1')).body.articles).toHaveLength(0);
    expect((await call('put', `/affairs/articles/${id}/position`, 'rb-1', { position: 2 })).status).toBe(400);
  });

  it('highlights validate the quote, dedupe, cap at 100, and are private', async () => {
    const id = await addArticle(db);
    expect((await call('post', `/affairs/articles/${id}/highlights`, 'h-a', hl('b1', 0, 10, 'wrong text'))).status).toBe(422);
    expect((await call('post', `/affairs/articles/${id}/highlights`, 'h-a', hl('zz'))).status).toBe(422);
    const ok = await call('post', `/affairs/articles/${id}/highlights`, 'h-a', hl());
    expect(ok.status).toBe(201);
    const again = await call('post', `/affairs/articles/${id}/highlights`, 'h-a', hl());
    expect(again.status).toBe(200);
    expect(again.body.highlight.id).toBe(ok.body.highlight.id);
    expect((await call('delete', `/affairs/articles/${id}/highlights/${ok.body.highlight.id}`, 'h-b')).status).toBe(404);
    expect((await call('delete', `/affairs/articles/${id}/highlights/${ok.body.highlight.id}`, 'h-a')).status).toBe(204);
    // cap
    const uid = await userIdOf(db, 'h-a');
    const fill = Array.from({ length: 100 }, (_, i) => ({ id: newId(), blockId: 'b1', start: 0, end: 1 + (i % 5), quote: 'x', createdAt: new Date().toISOString() }));
    await setState(db, uid, id, { highlights: fill });
    expect((await call('post', `/affairs/articles/${id}/highlights`, 'h-a', hl())).status).toBe(409);
  });

  it('retracted: 404 unless bookmarked, then 200 with no blocks', async () => {
    const id = await addArticle(db, { status: 'retracted', retractReason: 'withdrawn' });
    expect((await call('get', `/affairs/articles/${id}`, 'x-1')).status).toBe(404);
    expect((await call('post', `/affairs/articles/${id}/bookmark`, 'x-1')).status).toBe(404);
    await call('get', '/affairs/articles', 'x-2');
    await setState(db, await userIdOf(db, 'x-2'), id, { bookmarkedAt: new Date() });
    const a = (await call('get', `/affairs/articles/${id}`, 'x-2')).body.article;
    expect(a).toMatchObject({ retracted: true, blocks: null, retractReason: 'withdrawn' });
    expect((await call('post', `/affairs/articles/${id}/unbookmark`, 'x-2')).status).toBe(204);
  });

  it('next/prev follow date order and are null at the ends', async () => {
    const day = '2026-09-09';
    const a1 = await addArticle(db, { publishedAt: ist(`${day}T08:00:00`) });
    const a2 = await addArticle(db, { publishedAt: ist(`${day}T09:00:00`) });
    const a3 = await addArticle(db, { publishedAt: ist(`${day}T10:00:00`) });
    const get = async (id: string) => (await call('get', `/affairs/articles/${id}`, 'n-1')).body.article;
    expect((await get(a3)).prev).toBeNull();
    expect((await get(a3)).next.id).toBe(a2);
    expect((await get(a2)).prev.id).toBe(a3);
    expect((await get(a2)).next.id).toBe(a1);
    expect((await get(a1)).next).toBeNull();
  });

  it('related returns lessons under the mapped subject and never another user\'s notes', async () => {
    const id = await addArticle(db, { slug: 'prelims-polity' });
    const r = await call('get', `/affairs/articles/${id}/related`, 'rel-1');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.lessons)).toBe(true);
    expect(r.body.practice[0]).toMatchObject({ title: 'Indian Polity' });
    expect(r.body.notes).toEqual([]);
  });

  it('report creates an open row; a bad kind is 400', async () => {
    const id = await addArticle(db);
    const r = await call('post', `/affairs/articles/${id}/report`, 'rp-1', { kind: 'mapping', message: 'wrong subject' });
    expect(r.status).toBe(201);
    expect((await db.select().from(articleReports).where(eq(articleReports.articleId, id)))[0]).toMatchObject({ status: 'open', kind: 'mapping' });
    expect((await call('post', `/affairs/articles/${id}/report`, 'rp-1', { kind: 'other', message: 'x' })).status).toBe(400);
    expect(await db.select().from(articles).where(eq(articles.id, id))).toHaveLength(1);
  });
});
