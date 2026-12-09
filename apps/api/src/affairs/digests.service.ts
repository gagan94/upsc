import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { addDaysISO, dayRange } from '../common/dates';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { articles, digestItems, digests } from '../db/schema';
import { ArticlesService } from './articles.service';

const IST = 'Asia/Kolkata';
const GROUP_ORDER = ['GS1', 'GS2', 'GS3', 'GS4', 'Prelims', 'CSAT', 'Essay', 'Other'];
const GROUP_TITLE: Record<string, string> = { GS1: 'GS I', GS2: 'GS II', GS3: 'GS III', GS4: 'GS IV', Prelims: 'Prelims', CSAT: 'CSAT', Essay: 'Essay', Other: 'Other' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function short(iso: string): string {
  return `${iso.slice(8, 10)} ${MON[Number(iso.slice(5, 7)) - 1]}`;
}
export const digestTitle = (start: string, end: string): string => `${short(start)}–${short(end)}`;

@Injectable()
export class DigestsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cards: ArticlesService,
  ) {}

  async listPublished() {
    const rows = await this.db
      .select({ d: digests, n: sql<number>`(select count(*)::int from affairs.digest_items i where i.digest_id = ${digests.id})` })
      .from(digests)
      .where(eq(digests.status, 'published'))
      .orderBy(desc(digests.periodStart));
    return { digests: rows.map((r) => ({ id: r.d.id, title: r.d.title, periodStart: r.d.periodStart, periodEnd: r.d.periodEnd, articleCount: r.n })) };
  }

  async view(userId: string, id: string) {
    const [d] = await this.db.select().from(digests).where(and(eq(digests.id, id), eq(digests.status, 'published')));
    if (!d) throw new AppError(404, 'not_found', 'Digest not found');
    const items = await this.db
      .select({ articleId: digestItems.articleId, groupKey: digestItems.groupKey, position: digestItems.position, status: articles.status })
      .from(digestItems)
      .innerJoin(articles, eq(articles.id, digestItems.articleId))
      .where(and(eq(digestItems.digestId, id), sql`${articles.status} <> 'retracted'`))
      .orderBy(digestItems.position);
    const cards = await this.cards.cardsFor(userId, items.map((i) => i.articleId));
    const byId = new Map(cards.map((c) => [c.id, c]));
    const groups = GROUP_ORDER.map((key) => ({
      key,
      title: GROUP_TITLE[key],
      articles: items.filter((i) => i.groupKey === key).map((i) => byId.get(i.articleId)!).filter(Boolean),
    })).filter((g) => g.articles.length > 0);
    return { digest: { id: d.id, title: d.title, periodStart: d.periodStart, periodEnd: d.periodEnd }, groups };
  }

  async adminList() {
    const rows = await this.db
      .select({ d: digests, n: sql<number>`(select count(*)::int from affairs.digest_items i where i.digest_id = ${digests.id})` })
      .from(digests)
      .orderBy(desc(digests.periodStart));
    return { digests: rows.map((r) => ({ id: r.d.id, title: r.d.title, status: r.d.status, periodStart: r.d.periodStart, periodEnd: r.d.periodEnd, articleCount: r.n, publishedAt: r.d.publishedAt })) };
  }

  async generate(weekStart: string, editorId: string) {
    const dow = new Date(`${weekStart}T00:00:00Z`).getUTCDay();
    if (dow !== 1) throw new AppError(400, 'validation_failed', 'weekStart must be a Monday');
    const end = addDaysISO(weekStart, 6);
    const [existing] = await this.db.select().from(digests).where(and(eq(digests.kind, 'weekly'), eq(digests.periodStart, weekStart)));
    if (existing && existing.status === 'published') return { digest: { id: existing.id, status: existing.status, title: existing.title } };
    const range = { start: dayRange(weekStart, IST).start, end: dayRange(end, IST).end };
    const rows = await this.db
      .select({ id: articles.id, gs: articles.gsPapers })
      .from(articles)
      .where(and(inArray(articles.status, ['published', 'needs_review']), gte(articles.publishedAt, range.start), lt(articles.publishedAt, range.end)))
      .orderBy(desc(articles.publishedAt), desc(articles.id));
    const id = existing?.id ?? newId();
    if (!existing) {
      await this.db.insert(digests).values({ id, kind: 'weekly', periodStart: weekStart, periodEnd: end, status: 'draft', title: digestTitle(weekStart, end), editorId });
    } else {
      await this.db.delete(digestItems).where(eq(digestItems.digestId, id));
    }
    if (rows.length) {
      await this.db.insert(digestItems).values(
        rows.map((r, i) => ({ digestId: id, articleId: r.id, groupKey: GROUP_ORDER.includes(r.gs[0] ?? '') ? r.gs[0] : 'Other', position: i })),
      );
    }
    return { digest: { id, status: 'draft', title: digestTitle(weekStart, end), articleCount: rows.length } };
  }

  async publish(id: string, editorId: string) {
    const [d] = await this.db.select().from(digests).where(eq(digests.id, id));
    if (!d) throw new AppError(404, 'not_found', 'Digest not found');
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(digestItems).where(eq(digestItems.digestId, id));
    if (n === 0) throw new AppError(409, 'conflict', 'A digest needs at least one article');
    if (d.status !== 'published') await this.db.update(digests).set({ status: 'published', publishedAt: new Date(), editorId }).where(eq(digests.id, id));
    return { digest: { id, status: 'published', title: d.title } };
  }
}
