import { eq, inArray } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { blocksToText } from '../affairs/blocks';
import { articleAnalysis, articleSyllabusMap, articles, digestItems, digests, noteSources, syllabusNodes, userArticleState, users } from '../db/schema';
import { FakeAuthAdmin } from './auth-admin';
import { runSeed } from './run-seed';
import { articleSeedId, loadArticles } from './seed-affairs';
import { STUDENT_EMAIL } from './seed-planner';

jest.setTimeout(90000);

// Allowed numerals per article: any other digit run in a seeded text fails review (no invented figures).
const ALLOWED: Record<string, string[]> = {
  'finance-commission-transfers': ['280', '275', '270'],
  'inflation-target-band': ['2016', '4', '2', '6'],
  'ramsar-designation': ['1971'],
  'biodiversity-hotspots': ['1,500', '70'],
  'proportionality-test': ['2017', '14', '19', '21'],
  'gst-council-federalism': ['101st', '2016', '279A', '246A'],
  'anti-defection-tenth-schedule': ['52nd', '1985', '91st', '1992'],
  'government-of-india-act-1858': ['1857', '1858', '1773'],
  'basic-structure-doctrine': ['368', '1973', '1980', '13'],
  'probity-nolan-principles': ['1995', '2007'],
  'indus-waters-treaty': ['1960'],
  'withdrawn-duplicate-item': ['280'],
  'fifth-sixth-schedule': ['244', '244A'],
  'carbon-credit-trading-scheme': ['2015', '6'],
  'intangible-cultural-heritage': ['2003'],
};

describe('seedAffairs', () => {
  let db: Awaited<ReturnType<typeof createTestApp>>['db'];
  let close: () => Promise<void>;
  const NOW = new Date('2026-10-30T06:00:00Z'); // Friday 11:30 IST
  const opts = { demoPassword: 'test-password-1', authAdmin: new FakeAuthAdmin(), now: NOW };

  beforeAll(async () => {
    ({ db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    await runSeed(db, opts);
  });
  afterAll(() => close());

  const bySlug = async () => {
    const rows = await db.select().from(articles).where(inArray(articles.id, loadArticles().map((a) => articleSeedId(a.slug))));
    return new Map(loadArticles().map((a) => [a.slug, rows.find((r) => r.id === articleSeedId(a.slug))!]));
  };

  it('seeds 21 labelled sample articles and stays idempotent', async () => {
    const rows = [...(await bySlug()).values()];
    expect(rows).toHaveLength(21);
    expect(rows.every((r) => r.isSample && r.verificationStatus === 'platform_sample' && r.url === null)).toBe(true);
    await runSeed(db, opts);
    expect((await db.select().from(articles)).length).toBe(21);
    expect((await db.select().from(digests)).length).toBe(2);
  });

  it('puts five articles on Today (IST), flags the needs_review and retracted ones', async () => {
    const m = await bySlug();
    const today = [...m.values()].filter((r) => r.publishedAt.toISOString().startsWith('2026-10-30') || r.publishedAt.toISOString().startsWith('2026-10-29T1'));
    expect(today.map((r) => r.title).length).toBe(5);
    expect(m.get('governance-culture-essay')!.status).toBe('needs_review');
    expect(m.get('withdrawn-duplicate-item')!.status).toBe('retracted');
    expect([...m.values()].filter((r) => r.status === 'published')).toHaveLength(19);
  });

  it('maps every published article to known syllabus nodes', async () => {
    const m = await bySlug();
    for (const [slug, r] of m) {
      if (r.status === 'retracted') continue;
      const map = await db.select().from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, r.id));
      if (r.status === 'published') expect(map.length).toBeGreaterThan(0);
      for (const x of map) expect((await db.select().from(syllabusNodes).where(eq(syllabusNodes.id, x.syllabusNodeId))).length).toBe(1);
      expect(slug.length).toBeGreaterThan(0);
    }
  });

  it('has a published digest for the previous week and a draft for this week', async () => {
    const ds = await db.select().from(digests);
    const byStatus = Object.fromEntries(ds.map((d) => [d.status, d]));
    expect(byStatus.published.periodStart).toBe('2026-10-19');
    expect(byStatus.draft.periodStart).toBe('2026-10-26');
    expect((await db.select().from(digestItems).where(eq(digestItems.digestId, byStatus.published.id))).length).toBeGreaterThan(0);
    expect((await db.select().from(digestItems).where(eq(digestItems.digestId, byStatus.draft.id))).length).toBeGreaterThan(0);
  });

  it('gives the demo student read, saved and highlighted state plus an excerpt whose quote is verbatim in article 1', async () => {
    const [s] = await db.select().from(users).where(eq(users.email, STUDENT_EMAIL));
    const st = await db.select().from(userArticleState).where(eq(userArticleState.userId, s.id));
    expect(st.filter((x) => x.readAt)).toHaveLength(2);
    expect(st.filter((x) => x.bookmarkedAt)).toHaveLength(2);
    const a1 = (await bySlug()).get('finance-commission-transfers')!;
    const src = (await db.select().from(noteSources).where(eq(noteSources.sourceId, a1.id)))[0];
    expect(blocksToText(a1.bodyBlocks!)).toContain(src.quote!);
    const hl = st.find((x) => x.highlights.length)!.highlights[0];
    expect(a1.bodyBlocks!.find((b) => b.id === hl.blockId)!.text!.slice(hl.start, hl.end)).toBe(hl.quote);
  });

  it('keeps an editor mapping and a retraction across a re-seed', async () => {
    const m = await bySlug();
    const a = m.get('gst-council-federalism')!;
    const [node] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.slug, 'prelims-history'));
    await db.delete(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, a.id));
    await db.insert(articleSyllabusMap).values({ articleId: a.id, syllabusNodeId: node.id, examUse: 'prelims', confidence: 1, origin: 'editor' });
    await db.update(articles).set({ status: 'retracted' }).where(eq(articles.id, m.get('ramsar-designation')!.id));
    await runSeed(db, opts);
    const map = await db.select().from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, a.id));
    expect(map).toMatchObject([{ origin: 'editor', syllabusNodeId: node.id }]);
    expect((await bySlug()).get('ramsar-designation')!.status).toBe('retracted');
    expect(await db.select().from(articleAnalysis).where(eq(articleAnalysis.articleId, a.id))).toHaveLength(1);
  });

  it('contains no digits beyond the allowed per-article numerals', async () => {
    for (const a of loadArticles()) {
      const found = (`${a.title} ${a.summary} ${a.text} ${(a.hints?.prelimsPoints ?? []).join(' ')} ${(a.hints?.mainsAngles ?? []).join(' ')}`.match(/\d[\d,]*[A-Za-z]*/g) ?? []).map((x) => x.replace(/[,.]$/, ''));
      const allowed = ALLOWED[a.slug] ?? [];
      const extra = found.filter((f) => !allowed.includes(f));
      expect({ slug: a.slug, extra }).toEqual({ slug: a.slug, extra: [] });
    }
  });
});
