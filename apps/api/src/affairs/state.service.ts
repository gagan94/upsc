import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import {
  activities, articleAnalysis, articleReports, articleSyllabusMap, articles, Highlight, lessons, modules,
  noteSources, questions, subjects, syllabusNodes, userArticleState, userNotes,
} from '../db/schema';
import { blockText } from './blocks';
import { ArticleCard, ArticlesService } from './articles.service';

export const MAX_HIGHLIGHTS = 100;
const IST_DAY = sql`((${articles.publishedAt} at time zone 'Asia/Kolkata')::date)`;

@Injectable()
export class StateService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cards: ArticlesService,
  ) {}

  private async visible(userId: string, id: string) {
    const [a] = await this.db.select().from(articles).where(eq(articles.id, id));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    const [st] = await this.db.select().from(userArticleState).where(and(eq(userArticleState.userId, userId), eq(userArticleState.articleId, id)));
    if (a.status === 'retracted' && !st?.bookmarkedAt) throw new AppError(404, 'not_found', 'Article not found');
    return { a, st };
  }

  async detail(userId: string, id: string) {
    const { a, st } = await this.visible(userId, id);
    const [card] = await this.cards.toCards(userId, [a]);
    const [an] = await this.db.select().from(articleAnalysis).where(eq(articleAnalysis.articleId, id));
    const syllabus = await this.db
      .select({ nodeId: syllabusNodes.id, title: syllabusNodes.title, paper: syllabusNodes.paper, examUse: articleSyllabusMap.examUse, confidence: articleSyllabusMap.confidence, origin: articleSyllabusMap.origin })
      .from(articleSyllabusMap)
      .innerJoin(syllabusNodes, eq(syllabusNodes.id, articleSyllabusMap.syllabusNodeId))
      .where(eq(articleSyllabusMap.articleId, id));
    const retracted = a.status === 'retracted';
    const neighbours = retracted
      ? { next: null, prev: null }
      : await this.neighbours(a.id, a.publishedAt);
    return {
      article: {
        ...card,
        url: a.isSample ? null : a.url,
        author: a.author,
        summary: a.summary,
        blocks: retracted || !a.redistributionAllowed ? null : a.bodyBlocks,
        bodyAvailable: !retracted && a.redistributionAllowed && !!a.bodyBlocks,
        retractReason: retracted ? a.retractReason : null,
        verificationStatus: a.verificationStatus,
        analysis: { overview: an?.overview ?? '', prelimsPoints: an?.prelimsPoints ?? [], mainsAngles: an?.mainsAngles ?? [] },
        syllabus,
        state: { readAt: st?.readAt?.toISOString() ?? null, bookmarkedAt: st?.bookmarkedAt?.toISOString() ?? null, lastPosition: st?.lastPosition ?? null, highlights: st?.highlights ?? [] },
        ...neighbours,
      },
    };
  }

  /** Adjacent published articles on the same IST date, newest first ("prev" is newer, "next" is older). */
  private async neighbours(id: string, at: Date) {
    const sameDay = sql`${IST_DAY} = ((${at.toISOString()}::timestamptz at time zone 'Asia/Kolkata')::date)`;
    const live = sql`${articles.status} <> 'retracted'`;
    const [older] = await this.db.select({ id: articles.id, title: articles.title }).from(articles)
      .where(and(live, sameDay, sql`(${articles.publishedAt}, ${articles.id}) < (${at.toISOString()}::timestamptz, ${id}::uuid)`)).orderBy(desc(articles.publishedAt), desc(articles.id)).limit(1);
    const [newer] = await this.db.select({ id: articles.id, title: articles.title }).from(articles)
      .where(and(live, sameDay, sql`(${articles.publishedAt}, ${articles.id}) > (${at.toISOString()}::timestamptz, ${id}::uuid)`)).orderBy(asc(articles.publishedAt), asc(articles.id)).limit(1);
    return { next: older ?? null, prev: newer ?? null };
  }

  async related(userId: string, id: string) {
    const { a } = await this.visible(userId, id);
    const mapped = await this.db.select({ nodeId: articleSyllabusMap.syllabusNodeId }).from(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, id));
    const nodeIds = mapped.map((m) => m.nodeId);
    let lessonRows: { id: string; title: string }[] = [];
    let practice: { subjectId: string; title: string; questionCount: number; href: string }[] = [];
    if (nodeIds.length) {
      const subs = await this.db.select().from(subjects).where(and(inArray(subjects.syllabusNodeId, nodeIds), eq(subjects.status, 'published')));
      if (subs.length) {
        lessonRows = await this.db
          .select({ id: activities.id, title: activities.title })
          .from(activities)
          .innerJoin(lessons, eq(lessons.activityId, activities.id))
          .innerJoin(modules, eq(modules.id, activities.moduleId))
          .where(and(inArray(modules.subjectId, subs.map((s) => s.id)), eq(activities.status, 'published'), eq(activities.type, 'lesson')))
          .orderBy(asc(modules.order), asc(activities.order))
          .limit(5);
        for (const s of subs) {
          const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(questions).where(and(eq(questions.subjectNodeId, s.syllabusNodeId), eq(questions.status, 'published')));
          practice.push({ subjectId: s.id, title: s.title, questionCount: n, href: `/prelims?subject=${s.id}` });
        }
      }
    }
    const notes = await this.db
      .selectDistinct({ id: userNotes.id, title: userNotes.title })
      .from(noteSources)
      .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
      .where(and(eq(noteSources.sourceId, a.id), eq(userNotes.userId, userId), sql`${userNotes.deletedAt} is null`));
    return { lessons: lessonRows.map((l) => ({ ...l, href: '/learn' })), practice, notes };
  }

  private async upsert(userId: string, articleId: string, set: Partial<typeof userArticleState.$inferInsert>) {
    await this.db
      .insert(userArticleState)
      .values({ userId, articleId, ...set })
      .onConflictDoUpdate({ target: [userArticleState.userId, userArticleState.articleId], set: { ...set, updatedAt: new Date() } });
  }

  async markRead(userId: string, id: string, position?: number) {
    const { st } = await this.visible(userId, id);
    await this.upsert(userId, id, { readAt: st?.readAt ?? new Date(), ...(position !== undefined ? { lastPosition: position } : {}) });
  }
  async markUnread(userId: string, id: string) {
    await this.visible(userId, id);
    await this.upsert(userId, id, { readAt: null });
  }
  async bookmark(userId: string, id: string) {
    const { a, st } = await this.visible(userId, id);
    if (a.status === 'retracted' && !st?.bookmarkedAt) throw new AppError(404, 'not_found', 'Article not found');
    await this.upsert(userId, id, { bookmarkedAt: st?.bookmarkedAt ?? new Date() });
  }
  async unbookmark(userId: string, id: string) {
    const [a] = await this.db.select({ id: articles.id }).from(articles).where(eq(articles.id, id));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    await this.upsert(userId, id, { bookmarkedAt: null });
  }
  async setPosition(userId: string, id: string, position: number) {
    await this.visible(userId, id);
    await this.upsert(userId, id, { lastPosition: position });
  }

  async addHighlight(userId: string, id: string, h: { blockId: string; start: number; end: number; quote: string }): Promise<{ highlight: Highlight; created: boolean }> {
    const { a, st } = await this.visible(userId, id);
    if (a.status === 'retracted' || !a.redistributionAllowed || !a.bodyBlocks) throw new AppError(409, 'excerpt_not_allowed', 'This article cannot be highlighted');
    const block = a.bodyBlocks.find((b) => b.id === h.blockId);
    const text = block ? blockText(block) : '';
    if (!block || h.start < 0 || h.end <= h.start || h.end > text.length || text.slice(h.start, h.end) !== h.quote) {
      throw new AppError(422, 'quote_not_in_source', 'The selected text does not match the article');
    }
    const list = st?.highlights ?? [];
    const same = list.find((x) => x.blockId === h.blockId && x.start === h.start && x.end === h.end);
    if (same) return { highlight: same, created: false };
    if (list.length >= MAX_HIGHLIGHTS) throw new AppError(409, 'limit_reached', 'Highlight limit reached');
    const highlight: Highlight = { id: randomUUID(), ...h, createdAt: new Date().toISOString() };
    await this.upsert(userId, id, { highlights: [...list, highlight] });
    return { highlight, created: true };
  }
  async removeHighlight(userId: string, id: string, highlightId: string) {
    const [st] = await this.db.select().from(userArticleState).where(and(eq(userArticleState.userId, userId), eq(userArticleState.articleId, id)));
    if (!st?.highlights.some((h) => h.id === highlightId)) throw new AppError(404, 'not_found', 'Highlight not found');
    await this.upsert(userId, id, { highlights: st.highlights.filter((h) => h.id !== highlightId) });
  }

  async report(userId: string, id: string, kind: 'mapping' | 'error', message: string) {
    await this.visible(userId, id);
    const row = { id: newId(), userId, articleId: id, kind, message };
    await this.db.insert(articleReports).values(row);
    return { id: row.id };
  }
}
export type { ArticleCard };
