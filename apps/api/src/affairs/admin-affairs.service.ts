import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { DB, Db } from '../db/db.module';
import { articleReports, articleSyllabusMap, articles, ingestLog, syllabusNodes } from '../db/schema';
import { SourcesService } from '../notes/sources.service';
import { paperOfSlug } from './mapper';

export const patchArticleSchema = z.object({
  syllabusNodeIds: z.array(z.string().uuid()).min(1).max(5).optional(),
  examUse: z.array(z.enum(['prelims', 'mains'])).max(2).optional(),
  gsPapers: z.array(z.string().max(10)).max(7).optional(),
  verificationStatus: z.enum(['pending', 'verified']).optional(),
  status: z.enum(['published', 'retracted']).optional(),
  retractReason: z.string().max(500).optional(),
});

@Injectable()
export class AdminAffairsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sources: SourcesService,
  ) {}

  async queue(status: 'needs_review' | 'reports' | 'retracted') {
    if (status === 'reports') {
      const rows = await this.db
        .select({ id: articleReports.id, kind: articleReports.kind, message: articleReports.message, createdAt: articleReports.createdAt, articleId: articles.id, title: articles.title, reporterId: articleReports.userId })
        .from(articleReports)
        .innerJoin(articles, eq(articles.id, articleReports.articleId))
        .where(eq(articleReports.status, 'open'))
        .orderBy(desc(articleReports.createdAt));
      return { items: rows };
    }
    const rows = await this.db.select().from(articles).where(eq(articles.status, status)).orderBy(desc(articles.publishedAt)).limit(100);
    const maps = rows.length
      ? await this.db
          .select({ articleId: articleSyllabusMap.articleId, nodeId: syllabusNodes.id, title: syllabusNodes.title, slug: syllabusNodes.slug, confidence: articleSyllabusMap.confidence, origin: articleSyllabusMap.origin })
          .from(articleSyllabusMap)
          .innerJoin(syllabusNodes, eq(syllabusNodes.id, articleSyllabusMap.syllabusNodeId))
          .where(inArray(articleSyllabusMap.articleId, rows.map((r) => r.id)))
      : [];
    return {
      items: rows.map((a) => ({
        id: a.id, title: a.title, source: a.source, publishedAt: a.publishedAt.toISOString(), status: a.status, isSample: a.isSample,
        verificationStatus: a.verificationStatus, brief: a.brief, mapping: maps.filter((m) => m.articleId === a.id),
      })),
    };
  }

  async patch(editorId: string, id: string, raw: unknown) {
    const p = parse(patchArticleSchema, raw);
    const [a] = await this.db.select().from(articles).where(eq(articles.id, id));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    const set: Partial<typeof articles.$inferInsert> = { updatedAt: new Date() };
    if (p.syllabusNodeIds) {
      const nodes = await this.db.select().from(syllabusNodes).where(inArray(syllabusNodes.id, p.syllabusNodeIds));
      if (nodes.length !== p.syllabusNodeIds.length) throw new AppError(400, 'validation_failed', 'Unknown syllabus node');
      await this.db.delete(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, id));
      await this.db.insert(articleSyllabusMap).values(
        nodes.map((n) => ({ articleId: id, syllabusNodeId: n.id, examUse: (n.slug.startsWith('mains') ? 'mains' : 'prelims') as 'mains' | 'prelims', confidence: 1, origin: 'editor' as const })),
      );
      set.subjectIds = nodes.map((n) => n.id);
      set.gsPapers = p.gsPapers ?? [...new Set(nodes.map((n) => paperOfSlug(n.slug)).filter((x): x is string => !!x))];
      if (a.status === 'needs_review') set.status = 'published';
    } else if (p.gsPapers) set.gsPapers = p.gsPapers;
    if (p.examUse) set.examUse = p.examUse;
    if (p.verificationStatus === 'verified') {
      set.verificationStatus = 'verified';
      set.verifiedBy = editorId;
      set.verifiedAt = new Date();
    } else if (p.verificationStatus === 'pending') {
      set.verificationStatus = 'pending';
      set.verifiedBy = null;
      set.verifiedAt = null;
    }
    if (p.status === 'retracted' && a.status !== 'retracted') {
      set.status = 'retracted';
      set.retractedAt = new Date();
      set.retractReason = p.retractReason ?? 'Withdrawn by an editor';
    }
    await this.db.update(articles).set(set).where(eq(articles.id, id));
    if (set.status === 'retracted') await this.sources.markUnavailable(id);
    const [fresh] = await this.db.select().from(articles).where(eq(articles.id, id));
    return { article: { id, status: fresh.status, verificationStatus: fresh.verificationStatus, gsPapers: fresh.gsPapers, subjectIds: fresh.subjectIds } };
  }

  async resolveReport(id: string) {
    const rows = await this.db.update(articleReports).set({ status: 'resolved' }).where(and(eq(articleReports.id, id))).returning({ id: articleReports.id });
    if (rows.length === 0) throw new AppError(404, 'not_found', 'Report not found');
    return { id };
  }

  async ingestLog(result: string | undefined, cursor: string | undefined) {
    const before = cursor ? new Date(cursor) : null;
    if (before && Number.isNaN(before.getTime())) throw new AppError(400, 'invalid_cursor', 'Invalid cursor');
    const conds = [result ? eq(ingestLog.result, result as never) : undefined, before ? lt(ingestLog.receivedAt, before) : undefined].filter((x) => !!x);
    const rows = await this.db
      .select({ id: ingestLog.id, receivedAt: ingestLog.receivedAt, result: ingestLog.result, error: ingestLog.error, articleId: ingestLog.articleId, idempotencyKey: ingestLog.idempotencyKey })
      .from(ingestLog)
      .where(and(...conds))
      .orderBy(desc(ingestLog.receivedAt))
      .limit(51);
    const page = rows.slice(0, 50);
    return { items: page, nextCursor: rows.length > 50 ? page[page.length - 1].receivedAt.toISOString() : null };
  }
}
