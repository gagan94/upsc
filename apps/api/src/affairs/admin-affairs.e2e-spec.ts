import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { articleReports, articleSyllabusMap, articles, digests, digestItems, ingestLog, syllabusNodes, users } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { addArticle, caller, userIdOf } from './affairs-test-helpers';
import { digestTitle } from './digests.service';

jest.setTimeout(60000);
const ist = (iso: string) => new Date(`${iso}+05:30`);

describe('affairs admin and digests', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let call: ReturnType<typeof caller>;
  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    call = caller(app);
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
    for (const [sub, role] of [['adm', 'admin'], ['edt', 'content_editor']] as const) {
      await call('get', '/affairs/articles', sub);
      await db.update(users).set({ roles: [role] }).where(eq(users.id, await userIdOf(db, sub)));
    }
    await call('get', '/affairs/articles', 'stu');
  });
  afterAll(() => close());
  const nodeId = async (slug: string) => (await db.select().from(syllabusNodes).where(eq(syllabusNodes.slug, slug)))[0].id;

  describe('review queue', () => {
    it('lists needs_review; a patch publishes it with an editor mapping and it leaves the queue', async () => {
      const id = await addArticle(db, { status: 'needs_review', title: 'Pending item' });
      const q = await call('get', '/admin/affairs/queue?status=needs_review', 'edt');
      expect(q.body.items.map((i: { id: string }) => i.id)).toContain(id);
      const r = await call('patch', `/admin/affairs/articles/${id}`, 'edt', { syllabusNodeIds: [await nodeId('prelims-polity')] });
      expect(r.status).toBe(200);
      expect(r.body.article.status).toBe('published');
      const map = await db.select().from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, id));
      expect(map).toMatchObject([{ origin: 'editor', confidence: 1 }]);
      expect((await call('get', '/admin/affairs/queue?status=needs_review', 'edt')).body.items.map((i: { id: string }) => i.id)).not.toContain(id);
    });
    it('rejects an empty mapping, verifies, and retracting hides it from today', async () => {
      const id = await addArticle(db, { publishedAt: ist('2026-10-05T10:00:00') });
      expect((await call('patch', `/admin/affairs/articles/${id}`, 'adm', { syllabusNodeIds: [] })).status).toBe(400);
      await call('patch', `/admin/affairs/articles/${id}`, 'adm', { verificationStatus: 'verified' });
      const [a] = await db.select().from(articles).where(eq(articles.id, id));
      expect(a.verifiedBy).toBe(await userIdOf(db, 'adm'));
      await call('patch', `/admin/affairs/articles/${id}`, 'adm', { status: 'retracted', retractReason: 'dup' });
      const day = await call('get', '/affairs/articles?date=2026-10-05', 'stu');
      expect(day.body.articles.map((x: { id: string }) => x.id)).not.toContain(id);
    });
    it('students are forbidden; reports can be listed and resolved', async () => {
      expect((await call('get', '/admin/affairs/queue', 'stu')).status).toBe(403);
      const id = await addArticle(db);
      const rid = newId();
      await db.insert(articleReports).values({ id: rid, userId: await userIdOf(db, 'stu'), articleId: id, kind: 'error', message: 'typo' });
      const q = await call('get', '/admin/affairs/queue?status=reports', 'edt');
      expect(q.body.items.find((i: { id: string }) => i.id === rid)).toMatchObject({ title: 'Finance Commission report', message: 'typo' });
      expect((await call('post', `/admin/affairs/reports/${rid}/resolve`, 'edt')).status).toBe(200);
      expect((await call('get', '/admin/affairs/queue?status=reports', 'edt')).body.items.find((i: { id: string }) => i.id === rid)).toBeUndefined();
    });
    it('ingest log filters by result and never exposes payloads', async () => {
      await db.insert(ingestLog).values({ id: newId(), idempotencyKey: 'unsigned', payloadHash: 'h', result: 'rejected', error: 'invalid_signature' });
      const r = await call('get', '/admin/affairs/ingest-log?result=rejected', 'adm');
      expect(r.body.items.length).toBeGreaterThan(0);
      expect(r.body.items.every((i: { result: string }) => i.result === 'rejected')).toBe(true);
      expect(JSON.stringify(r.body)).not.toContain('payloadHash');
    });
  });

  describe('digests', () => {
    const monday = '2026-09-28';
    it('title format', () => expect(digestTitle('2026-09-28', '2026-10-04')).toBe('28 Sep–04 Oct'));
    it('generates a grouped draft, is idempotent, rejects non-Mondays, publishes for students only after publish', async () => {
      const a = await addArticle(db, { gsPapers: ['GS2'], publishedAt: ist('2026-09-29T10:00:00') });
      const b = await addArticle(db, { gsPapers: ['GS3'], publishedAt: ist('2026-10-04T23:30:00') });
      await addArticle(db, { gsPapers: ['GS3'], publishedAt: ist('2026-10-05T00:30:00') }); // next week
      expect((await call('post', '/admin/affairs/digests', 'adm', { weekStart: '2026-09-29' })).status).toBe(400);
      const g1 = await call('post', '/admin/affairs/digests', 'adm', { weekStart: monday });
      const g2 = await call('post', '/admin/affairs/digests', 'adm', { weekStart: monday });
      expect(g1.body.digest.id).toBe(g2.body.digest.id);
      expect(g1.body.digest.title).toBe('28 Sep–04 Oct');
      const id = g1.body.digest.id;
      expect((await db.select().from(digestItems).where(eq(digestItems.digestId, id))).map((i) => i.articleId).sort()).toEqual([a, b].sort());
      expect((await call('get', `/affairs/digests/${id}`, 'stu')).status).toBe(404);
      expect((await call('get', '/affairs/digests', 'stu')).body.digests).toHaveLength(0);
      expect((await call('post', '/admin/affairs/digests', 'stu', { weekStart: monday })).status).toBe(403);
      expect((await call('post', `/admin/affairs/digests/${id}/publish`, 'adm')).status).toBe(200);
      const view = await call('get', `/affairs/digests/${id}`, 'stu');
      expect(view.body.groups.map((g: { key: string }) => g.key)).toEqual(['GS2', 'GS3']);
      expect((await call('get', '/affairs/digests', 'stu')).body.digests[0]).toMatchObject({ id, articleCount: 2 });
      await db.update(articles).set({ status: 'retracted' }).where(eq(articles.id, a));
      const after = await call('get', `/affairs/digests/${id}`, 'stu');
      expect(after.body.groups.map((g: { key: string }) => g.key)).toEqual(['GS3']);
      expect(await db.select().from(digestItems).where(eq(digestItems.digestId, id))).toHaveLength(2);
      expect((await db.select().from(digests).where(eq(digests.id, id)))[0].status).toBe('published');
    });
    it('publishing an empty week is a 409', async () => {
      const g = await call('post', '/admin/affairs/digests', 'adm', { weekStart: '2025-01-06' });
      expect((await call('post', `/admin/affairs/digests/${g.body.digest.id}/publish`, 'adm')).status).toBe(409);
    });
  });
});
