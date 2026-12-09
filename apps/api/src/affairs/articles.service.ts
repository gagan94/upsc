import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql, SQL } from 'drizzle-orm';
import { addDaysISO, localDateOf } from '../common/dates';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { articles, syllabusNodes, userArticleState } from '../db/schema';

const IST = 'Asia/Kolkata';

export interface ArticleCard {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  gsPapers: string[];
  subjects: { id: string; title: string }[];
  examUse: string[];
  readMinutes: number;
  brief: string;
  status: string;
  mappingPending: boolean;
  isSample: boolean;
  read: boolean;
  bookmarked: boolean;
  retracted: boolean;
}

export interface FeedQuery {
  tab: 'today' | 'saved' | 'archive';
  date?: string;
  from?: string;
  to?: string;
  source?: string[];
  gs?: string[];
  subject?: string[];
  exam?: string[];
  read?: 'read' | 'unread';
  sort?: 'newest' | 'oldest';
  q?: string;
  cursor?: string;
  limit: number;
}

const istDate = sql`((${articles.publishedAt} at time zone 'Asia/Kolkata')::date)`;
const ftsDoc = sql`to_tsvector('english', ${articles.title} || ' ' || ${articles.summary} || ' ' || coalesce(${articles.bodyText}, ''))`;

function encodeKey(ts: string, id: string): string {
  return Buffer.from(`k|${ts}|${id}`).toString('base64url');
}
function decodeKey(raw: string): { kind: 'k'; ts: string; id: string } | { kind: 'o'; n: number } {
  const bad = () => new AppError(400, 'invalid_cursor', 'Invalid cursor');
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) throw bad();
  const parts = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (parts[0] === 'o' && /^\d{1,6}$/.test(parts[1] ?? '')) return { kind: 'o', n: Number(parts[1]) };
  if (parts[0] === 'k' && parts.length === 3 && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(parts[1]) && /^[0-9a-f-]{36}$/i.test(parts[2])) return { kind: 'k', ts: parts[1], id: parts[2] };
  throw bad();
}
const encodeOffset = (n: number) => Buffer.from(`o|${n}`).toString('base64url');

@Injectable()
export class ArticlesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Cards (with the caller's read/bookmark state) for the given article ids, in the given order. */
  async cardsFor(userId: string, ids: string[]): Promise<ArticleCard[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(articles).where(inArray(articles.id, ids));
    return this.toCards(userId, ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is typeof rows[number] => !!r));
  }

  async toCards(userId: string, rows: (typeof articles.$inferSelect)[]): Promise<ArticleCard[]> {
    if (rows.length === 0) return [];
    const subjectIds = [...new Set(rows.flatMap((r) => r.subjectIds))];
    const nodes = subjectIds.length ? await this.db.select({ id: syllabusNodes.id, title: syllabusNodes.title }).from(syllabusNodes).where(inArray(syllabusNodes.id, subjectIds)) : [];
    const titleOf = new Map(nodes.map((n) => [n.id, n.title]));
    const states = await this.db
      .select({ articleId: userArticleState.articleId, readAt: userArticleState.readAt, bookmarkedAt: userArticleState.bookmarkedAt })
      .from(userArticleState)
      .where(and(eq(userArticleState.userId, userId), inArray(userArticleState.articleId, rows.map((r) => r.id))));
    const st = new Map(states.map((s) => [s.articleId, s]));
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      source: r.source,
      publishedAt: r.publishedAt.toISOString(),
      gsPapers: r.gsPapers,
      subjects: r.subjectIds.filter((id) => titleOf.has(id)).map((id) => ({ id, title: titleOf.get(id)! })),
      examUse: r.examUse,
      readMinutes: r.readMinutes,
      brief: r.brief,
      status: r.status,
      mappingPending: r.status === 'needs_review',
      isSample: r.isSample,
      read: !!st.get(r.id)?.readAt,
      bookmarked: !!st.get(r.id)?.bookmarkedAt,
      retracted: r.status === 'retracted',
    }));
  }

  private async subjectIdsFor(values: string[]): Promise<string[]> {
    const rows = await this.db.select({ id: syllabusNodes.id, slug: syllabusNodes.slug }).from(syllabusNodes);
    return rows.filter((r) => values.includes(r.id) || values.includes(r.slug)).map((r) => r.id);
  }

  async list(userId: string, q: FeedQuery, now = new Date()): Promise<{ articles: ArticleCard[]; nextCursor: string | null; date: string | null; fellBack: boolean }> {
    const filters: SQL[] = [];
    if (q.source?.length) filters.push(inArray(articles.source, q.source as never[]));
    if (q.gs?.length) filters.push(sql`${articles.gsPapers} && ${sql.raw(`ARRAY[${q.gs.map((g) => `'${g.replace(/'/g, "''")}'`).join(',')}]::text[]`)}`);
    if (q.exam?.length) filters.push(sql`${articles.examUse} && ${sql.raw(`ARRAY[${q.exam.map((g) => `'${g.replace(/'/g, "''")}'`).join(',')}]::text[]`)}`);
    if (q.subject?.length) {
      const ids = await this.subjectIdsFor(q.subject);
      if (ids.length === 0) return { articles: [], nextCursor: null, date: null, fellBack: false };
      filters.push(sql`${articles.subjectIds} && ${sql.raw(`ARRAY[${ids.map((i) => `'${i}'`).join(',')}]::uuid[]`)}`);
    }
    if (q.read === 'read') filters.push(sql`exists (select 1 from affairs.user_article_state s where s.article_id = ${articles.id} and s.user_id = ${userId} and s.read_at is not null)`);
    if (q.read === 'unread') filters.push(sql`not exists (select 1 from affairs.user_article_state s where s.article_id = ${articles.id} and s.user_id = ${userId} and s.read_at is not null)`);
    const search = q.q?.trim();
    if (search) filters.push(sql`${ftsDoc} @@ websearch_to_tsquery('english', ${search})`);

    const today = localDateOf(now, IST);
    let date: string | null = null;
    let fellBack = false;
    const base: SQL[] = [...filters];

    if (q.tab === 'saved') {
      base.push(sql`exists (select 1 from affairs.user_article_state s where s.article_id = ${articles.id} and s.user_id = ${userId} and s.bookmarked_at is not null)`);
    } else {
      base.push(sql`${articles.status} <> 'retracted'`);
      if (q.tab === 'today') {
        if (!search) {
          date = q.date ?? today;
          const has = async (d: string) => {
            const r = await this.db.select({ id: articles.id }).from(articles).where(and(...base, sql`${istDate} = ${d}::date`)).limit(1);
            return r.length > 0;
          };
          if (!(await has(date))) {
            const [prev] = await this.db
              .select({ d: sql<string>`max(${istDate})::text` })
              .from(articles)
              .where(and(...base, sql`${istDate} < ${date}::date`));
            if (prev?.d) {
              date = prev.d;
              fellBack = true;
            }
          }
          base.push(sql`${istDate} = ${date}::date`);
        }
      } else {
        const to = q.to ?? addDaysISO(today, -1);
        const from = q.from ?? addDaysISO(to, -29);
        base.push(sql`${istDate} >= ${from}::date`, sql`${istDate} <= ${to}::date`);
      }
    }

    const limit = Math.min(Math.max(q.limit, 1), 50);
    const cursor = q.cursor ? decodeKey(q.cursor) : null;
    const useOffset = q.tab === 'saved' || !!search;
    const asc = q.sort === 'oldest';
    const where = [...base];
    const tsCol = sql<string>`to_char(${articles.publishedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    if (!useOffset && cursor?.kind === 'k') {
      where.push(asc ? sql`(${articles.publishedAt}, ${articles.id}) > (${cursor.ts}::timestamptz, ${cursor.id}::uuid)` : sql`(${articles.publishedAt}, ${articles.id}) < (${cursor.ts}::timestamptz, ${cursor.id}::uuid)`);
    }
    const offset = useOffset && cursor?.kind === 'o' ? cursor.n : 0;
    let order: SQL[];
    if (q.tab === 'saved') {
      order = [sql`(select s.bookmarked_at from affairs.user_article_state s where s.article_id = ${articles.id} and s.user_id = ${userId}) desc`, sql`${articles.id}`];
    } else if (search && !q.sort) {
      order = [sql`ts_rank(${ftsDoc}, websearch_to_tsquery('english', ${search})) + case when to_tsvector('english', ${articles.title}) @@ websearch_to_tsquery('english', ${search}) then 1 else 0 end desc`, sql`${articles.publishedAt} desc`, sql`${articles.id}`];
    } else {
      order = asc ? [sql`${articles.publishedAt} asc`, sql`${articles.id} asc`] : [sql`${articles.publishedAt} desc`, sql`${articles.id} desc`];
    }
    const rows = await this.db
      .select({ a: articles, ts: tsCol })
      .from(articles)
      .where(and(...where))
      .orderBy(...order)
      .limit(limit + 1)
      .offset(offset);
    const page = rows.slice(0, limit);
    let nextCursor: string | null = null;
    if (rows.length > limit) {
      nextCursor = useOffset ? encodeOffset(offset + limit) : encodeKey(page[page.length - 1].ts, page[page.length - 1].a.id);
    }
    return { articles: await this.toCards(userId, page.map((r) => r.a)), nextCursor, date, fellBack };
  }
}
