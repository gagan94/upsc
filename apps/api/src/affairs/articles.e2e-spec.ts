import { INestApplication } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { createTestApp } from '../../test/app';
import { TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { planEntitlements, plans } from '../db/schema';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { addArticle, caller, setState, userIdOf } from './affairs-test-helpers';

jest.setTimeout(60000);

// IST helpers: 2026-12-14 23:45 IST = 18:15Z; 2026-12-15 00:10 IST = 2026-12-14 18:40Z
const ist = (iso: string) => new Date(`${iso}+05:30`);

describe('affairs feed', () => {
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
  const ids = (r: { body: { articles: { id: string }[] } }) => r.body.articles.map((a) => a.id);

  it('401 unauthenticated', async () => {
    expect((await call('get', '/affairs/articles')).status).toBe(401);
  });

  it('today lists only the IST date; 23:45 IST belongs to that day, 00:10 IST to the next', async () => {
    const late = await addArticle(db, { title: 'late 14th', publishedAt: ist('2026-12-14T23:45:00') });
    const early = await addArticle(db, { title: 'early 15th', publishedAt: ist('2026-12-15T00:10:00') });
    const r14 = await call('get', '/affairs/articles?date=2026-12-14&sort=newest', 'f-1');
    expect(r14.status).toBe(200);
    expect(ids(r14)).toContain(late);
    expect(ids(r14)).not.toContain(early);
    expect(r14.body.fellBack).toBe(false);
    expect(ids(await call('get', '/affairs/articles?date=2026-12-15', 'f-1'))).toContain(early);
  });

  it('falls back to the latest earlier date with articles', async () => {
    const a = await addArticle(db, { title: 'old one', publishedAt: ist('2026-01-05T10:00:00') });
    const r = await call('get', '/affairs/articles?date=2026-01-07&source=pib&q=old', 'f-2');
    // q disables the date window; check the plain fallback with a gs filter instead
    expect(r.status).toBe(200);
    const r2 = await call('get', '/affairs/articles?date=2026-01-07&exam=mains&gs=GS2', 'f-2');
    expect(r2.body.fellBack).toBe(true);
    expect(r2.body.date).toBe('2026-01-05');
    expect(ids(r2)).toContain(a);
  });

  it('filters combine with AND', async () => {
    const day = '2026-03-10';
    const hit = await addArticle(db, { source: 'the_hindu', gsPapers: ['GS2'], examUse: ['prelims'], publishedAt: ist(`${day}T09:00:00`), slug: 'prelims-polity' });
    const wrongSource = await addArticle(db, { source: 'pib', gsPapers: ['GS2'], examUse: ['prelims'], publishedAt: ist(`${day}T09:01:00`), slug: 'prelims-polity' });
    const wrongGs = await addArticle(db, { source: 'the_hindu', gsPapers: ['GS3'], examUse: ['prelims'], publishedAt: ist(`${day}T09:02:00`), slug: 'prelims-polity' });
    const wrongSubject = await addArticle(db, { source: 'the_hindu', gsPapers: ['GS2'], examUse: ['prelims'], publishedAt: ist(`${day}T09:03:00`), slug: 'prelims-history' });
    const r = await call('get', `/affairs/articles?date=${day}&source=the_hindu&gs=GS2&exam=prelims&subject=prelims-polity`, 'f-3');
    expect(ids(r)).toEqual([hit]);
    for (const x of [wrongSource, wrongGs, wrongSubject]) expect(ids(r)).not.toContain(x);
    expect(r.body.articles[0].subjects[0].title).toBe('Indian Polity');
  });

  it('read=unread only excludes the caller\'s own read rows; sort=oldest reverses', async () => {
    const day = '2026-04-01';
    const a = await addArticle(db, { publishedAt: ist(`${day}T08:00:00`) });
    const b = await addArticle(db, { publishedAt: ist(`${day}T09:00:00`) });
    await call('get', '/affairs/articles', 'reader-a');
    await call('get', '/affairs/articles', 'reader-b');
    await setState(db, await userIdOf(db, 'reader-a'), a, { readAt: new Date() });
    await setState(db, await userIdOf(db, 'reader-b'), b, { readAt: new Date() });
    expect(ids(await call('get', `/affairs/articles?date=${day}&read=unread`, 'reader-a'))).toEqual([b]);
    expect(ids(await call('get', `/affairs/articles?date=${day}&read=unread`, 'reader-b'))).toEqual([a]);
    expect(ids(await call('get', `/affairs/articles?date=${day}&sort=oldest`, 'reader-a'))).toEqual([a, b]);
    expect(ids(await call('get', `/affairs/articles?date=${day}&sort=newest`, 'reader-a'))).toEqual([b, a]);
    const card = (await call('get', `/affairs/articles?date=${day}&read=read`, 'reader-a')).body.articles[0];
    expect(card).toMatchObject({ id: a, read: true, bookmarked: false });
  });

  it('search finds by title and body and ranks title hits first; retracted never appears', async () => {
    const body = await addArticle(db, { title: 'Unrelated headline', bodyText: 'a note on the zebracorn migration', summary: '', publishedAt: ist('2026-05-01T09:00:00') });
    const title = await addArticle(db, { title: 'Zebracorn census', bodyText: 'short', summary: '', publishedAt: ist('2026-05-01T08:00:00') });
    const gone = await addArticle(db, { title: 'Zebracorn retracted', status: 'retracted', publishedAt: ist('2026-05-01T07:00:00') });
    const r = await call('get', '/affairs/articles?q=zebracorn', 'f-5');
    expect(ids(r)).toEqual([title, body]);
    expect(ids(r)).not.toContain(gone);
  });

  it('retracted is absent from today/archive but present in the owner\'s saved; needs_review is flagged', async () => {
    const day = '2026-06-02';
    const ok = await addArticle(db, { publishedAt: ist(`${day}T09:00:00`) });
    const gone = await addArticle(db, { status: 'retracted', publishedAt: ist(`${day}T09:30:00`) });
    const pending = await addArticle(db, { status: 'needs_review', publishedAt: ist(`${day}T10:00:00`) });
    await call('get', '/affairs/articles', 'f-6');
    await setState(db, await userIdOf(db, 'f-6'), gone, { bookmarkedAt: new Date() });
    const today = await call('get', `/affairs/articles?date=${day}`, 'f-6');
    expect(ids(today).sort()).toEqual([ok, pending].sort());
    expect(today.body.articles.find((a: { id: string }) => a.id === pending).mappingPending).toBe(true);
    expect(ids(await call('get', '/affairs/articles?tab=archive&from=2026-06-01&to=2026-06-03', 'f-6'))).not.toContain(gone);
    const saved = await call('get', '/affairs/articles?tab=saved', 'f-6');
    expect(saved.body.articles).toHaveLength(1);
    expect(saved.body.articles[0]).toMatchObject({ id: gone, retracted: true, bookmarked: true });
    expect((await call('get', '/affairs/articles?tab=saved', 'f-other')).body.articles).toHaveLength(0);
  });

  it('paginates into disjoint pages covering every row, and clamps limit', async () => {
    const day = '2026-07-07';
    const made: string[] = [];
    for (let i = 0; i < 5; i++) made.push(await addArticle(db, { publishedAt: ist(`${day}T0${i + 1}:00:00`) }));
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 5; guard++) {
      const r: { body: { articles: { id: string }[]; nextCursor: string | null } } = (await call('get', `/affairs/articles?date=${day}&limit=2${cursor ? `&cursor=${cursor}` : ''}`, 'f-7')) as never;
      seen.push(...ids(r));
      cursor = r.body.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen.sort()).toEqual([...made].sort());
    expect((await call('get', `/affairs/articles?date=${day}&limit=51`, 'f-7')).status).toBe(200);
    expect((await call('get', `/affairs/articles?date=${day}&cursor=bogus!`, 'f-7')).status).toBe(400);
  });

  it('402 when affairs.read is disabled on the plan', async () => {
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(planEntitlements).set({ enabled: false }).where(and(eq(planEntitlements.planId, free.id), inArray(planEntitlements.featureKey, ['affairs.read'])));
    try {
      const r = await call('get', '/affairs/articles', 'ent-off');
      expect(r.status).toBe(402);
    } finally {
      await db.update(planEntitlements).set({ enabled: true }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'affairs.read')));
    }
  });
});
