import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { and, desc, eq, gte, ne, sql } from 'drizzle-orm';
import { readFileSync } from 'fs';
import { join } from 'path';
import { z } from 'zod';
import { APP_CONFIG, AppConfig } from '../common/config';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { ARTICLE_SOURCES, articleAnalysis, articleSyllabusMap, articles, ingestLog, syllabusNodes } from '../db/schema';
import { SourcesService } from '../notes/sources.service';
import { blocksToText, bodySchema, clip, normaliseBody, readMinutes } from './blocks';
import { mapToSyllabus } from './mapper';

const PAPERS = ['GS1', 'GS2', 'GS3', 'GS4', 'Prelims', 'CSAT', 'Essay'] as const;
const hintsSchema = z.object({
  gsPapers: z.array(z.enum(PAPERS)).max(7).optional(),
  syllabusSlugs: z.array(z.string().max(80)).max(10).optional(),
  examUse: z.array(z.enum(['prelims', 'mains'])).max(2).optional(),
  prelimsPoints: z.array(z.string().max(500)).max(10).optional(),
  mainsAngles: z.array(z.string().max(500)).max(10).optional(),
});
export const ingestSchema = z.object({
  source: z.enum(ARTICLE_SOURCES),
  sourceArticleId: z.string().min(1).max(200),
  url: z.string().url().max(2000).refine((u) => u.startsWith('https://'), 'url must be https'),
  title: z.string().min(1).max(300),
  author: z.string().max(200).optional(),
  publishedAt: z.string().datetime({ offset: true }),
  language: z.string().min(2).max(10),
  redistributionAllowed: z.boolean(),
  body: bodySchema.optional(),
  summary: z.string().max(600).optional(),
  tags: z.array(z.string().min(1).max(40)).max(10).optional(),
  hints: hintsSchema.optional(),
});
export type IngestPayload = z.infer<typeof ingestSchema>;

export const patchSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  summary: z.string().max(600).optional(),
  body: bodySchema.optional(),
  hints: hintsSchema.optional(),
});

const KEYWORDS: Record<string, string[]> = JSON.parse(readFileSync(join(__dirname, '../../seed-data/mapping-keywords.json'), 'utf8'));

@Injectable()
export class IngestService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly sources: SourcesService,
  ) {}

  private async nodeIds(): Promise<Map<string, string>> {
    const rows = await this.db.select({ id: syllabusNodes.id, slug: syllabusNodes.slug }).from(syllabusNodes);
    return new Map(rows.map((r) => [r.slug, r.id]));
  }

  private log(key: string, raw: unknown, result: 'created' | 'duplicate' | 'updated' | 'retracted' | 'rejected', articleId: string | null, error?: string) {
    return this.db.insert(ingestLog).values({
      id: newId(),
      idempotencyKey: key,
      payloadHash: createHash('sha256').update(JSON.stringify(raw ?? null)).digest('hex'),
      result,
      articleId,
      error: error ?? null,
    });
  }

  async ingest(raw: unknown): Promise<{ id: string; status: string; duplicate: boolean }> {
    let p: IngestPayload;
    try {
      p = parse(ingestSchema, raw);
    } catch (e) {
      await this.log('invalid', raw, 'rejected', null, 'validation_failed');
      throw e;
    }
    const key = `${p.source}:${p.sourceArticleId}`;
    if (p.language !== 'en') {
      await this.log(key, raw, 'rejected', null, 'unsupported_language');
      throw new AppError(422, 'unsupported_language', 'Only English articles are accepted');
    }
    const [existing] = await this.db.select({ id: articles.id, status: articles.status }).from(articles).where(and(eq(articles.source, p.source), eq(articles.sourceArticleId, p.sourceArticleId)));
    if (existing) {
      await this.log(key, raw, 'duplicate', existing.id);
      return { id: existing.id, status: existing.status, duplicate: true };
    }
    const nodeIds = await this.nodeIds();
    const body = p.body && p.redistributionAllowed ? normaliseBody(p.body) : null;
    const bodyText = body ? blocksToText(body) : null;
    const fullText = p.body ? ('text' in p.body ? p.body.text : blocksToText(normaliseBody(p.body))) : '';
    const summary = p.summary ?? '';
    const brief = clip(summary || (body?.find((b) => b.type === 'paragraph')?.text ?? fullText.split(/\n{2,}/)[0] ?? ''), 220);
    const mapped = mapToSyllabus({ title: p.title, summary, text: fullText, hints: p.hints }, KEYWORDS, new Set(nodeIds.keys()));
    const top = mapped.nodes[0];
    const status = top && top.confidence >= 0.7 ? 'published' : 'needs_review';
    const id = newId();
    const markSample = this.config.ingest.markSample;
    const inserted = await this.db.transaction(async (tx) => {
      const rows = await tx
        .insert(articles)
        .values({
          id,
          source: p.source,
          sourceArticleId: p.sourceArticleId,
          url: markSample ? null : p.url,
          title: p.title,
          author: p.author ?? null,
          publishedAt: new Date(p.publishedAt),
          language: p.language,
          bodyBlocks: body,
          bodyText,
          summary,
          brief,
          gsPapers: mapped.gsPapers,
          subjectIds: mapped.nodes.map((n) => nodeIds.get(n.slug)!),
          examUse: mapped.examUse,
          tags: p.tags ?? [],
          readMinutes: readMinutes(fullText || summary),
          redistributionAllowed: p.redistributionAllowed,
          status,
          verificationStatus: markSample ? 'platform_sample' : 'pending',
          isSample: markSample,
        })
        .onConflictDoNothing()
        .returning({ id: articles.id });
      if (rows.length === 0) return false;
      if (mapped.nodes.length) {
        await tx.insert(articleSyllabusMap).values(
          mapped.nodes.map((n) => ({ articleId: id, syllabusNodeId: nodeIds.get(n.slug)!, examUse: n.examUse, confidence: n.confidence, origin: n.origin })),
        );
      }
      await tx.insert(articleAnalysis).values({
        articleId: id,
        prelimsPoints: p.hints?.prelimsPoints ?? [],
        mainsAngles: p.hints?.mainsAngles ?? [],
        origin: 'producer',
      });
      return true;
    });
    if (!inserted) {
      const [row] = await this.db.select({ id: articles.id, status: articles.status }).from(articles).where(and(eq(articles.source, p.source), eq(articles.sourceArticleId, p.sourceArticleId)));
      await this.log(key, raw, 'duplicate', row.id);
      return { id: row.id, status: row.status, duplicate: true };
    }
    await this.log(key, raw, 'created', id, mapped.ignoredSlugs.length ? `ignored slugs: ${mapped.ignoredSlugs.join(',')}` : undefined);
    return { id, status, duplicate: false };
  }

  async update(id: string, raw: unknown): Promise<{ id: string }> {
    const patch = parse(patchSchema, raw);
    const [a] = await this.db.select().from(articles).where(eq(articles.id, id));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    const set: Partial<typeof articles.$inferInsert> = { updatedAt: new Date() };
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.summary !== undefined) set.summary = patch.summary;
    let fullText = a.bodyText ?? '';
    let bodyChanged = false;
    if (patch.body) {
      const blocks = normaliseBody(patch.body);
      fullText = blocksToText(blocks);
      if (a.redistributionAllowed) {
        set.bodyBlocks = blocks;
        set.bodyText = fullText;
        bodyChanged = true;
      }
      set.readMinutes = readMinutes(fullText);
    }
    if (patch.body || patch.summary !== undefined) {
      set.brief = clip((patch.summary ?? a.summary) || (set.bodyBlocks as { type: string; text?: string }[] | undefined)?.find((b) => b.type === 'paragraph')?.text || fullText.split(/\n{2,}/)[0] || '', 220);
    }
    const remap = !!patch.body || !!patch.hints || patch.title !== undefined || patch.summary !== undefined;
    const editorRows = await this.db.select().from(articleSyllabusMap).where(and(eq(articleSyllabusMap.articleId, id), eq(articleSyllabusMap.origin, 'editor')));
    if (remap && editorRows.length === 0) {
      const nodeIds = await this.nodeIds();
      const mapped = mapToSyllabus({ title: set.title ?? a.title, summary: set.summary ?? a.summary, text: fullText, hints: patch.hints }, KEYWORDS, new Set(nodeIds.keys()));
      await this.db.delete(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, id));
      if (mapped.nodes.length) {
        await this.db.insert(articleSyllabusMap).values(mapped.nodes.map((n) => ({ articleId: id, syllabusNodeId: nodeIds.get(n.slug)!, examUse: n.examUse, confidence: n.confidence, origin: n.origin })));
      }
      set.gsPapers = mapped.gsPapers;
      set.subjectIds = mapped.nodes.map((n) => nodeIds.get(n.slug)!);
      set.examUse = mapped.examUse;
      if (a.status !== 'retracted') set.status = mapped.nodes[0] && mapped.nodes[0].confidence >= 0.7 ? 'published' : 'needs_review';
    }
    await this.db.update(articles).set(set).where(eq(articles.id, id));
    if (patch.hints?.prelimsPoints || patch.hints?.mainsAngles) {
      await this.db
        .update(articleAnalysis)
        .set({ ...(patch.hints.prelimsPoints ? { prelimsPoints: patch.hints.prelimsPoints } : {}), ...(patch.hints.mainsAngles ? { mainsAngles: patch.hints.mainsAngles } : {}) })
        .where(and(eq(articleAnalysis.articleId, id), ne(articleAnalysis.origin, 'editor')));
    }
    if (bodyChanged) await this.sources.markChanged(id, fullText);
    await this.log(`${a.source}:${a.sourceArticleId}`, raw, 'updated', id);
    return { id };
  }

  async retract(id: string, raw: unknown): Promise<{ id: string; status: string }> {
    const { reason } = parse(z.object({ reason: z.string().min(1).max(500) }), raw);
    const [a] = await this.db.select().from(articles).where(eq(articles.id, id));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    if (a.status !== 'retracted') {
      await this.db.update(articles).set({ status: 'retracted', retractReason: reason, retractedAt: new Date(), updatedAt: new Date() }).where(eq(articles.id, id));
      await this.sources.markUnavailable(id);
      await this.log(`${a.source}:${a.sourceArticleId}`, raw, 'retracted', id);
    }
    return { id, status: 'retracted' };
  }

  async health(now = new Date()): Promise<{ ok: true; lastIngestAt: string | null; receivedLast24h: number; rejectedLast24h: number }> {
    const since = new Date(now.getTime() - 24 * 3600 * 1000);
    const [last] = await this.db.select({ at: ingestLog.receivedAt }).from(ingestLog).where(ne(ingestLog.result, 'rejected')).orderBy(desc(ingestLog.receivedAt)).limit(1);
    const rows = await this.db
      .select({ result: ingestLog.result, n: sql<number>`count(*)::int` })
      .from(ingestLog)
      .where(gte(ingestLog.receivedAt, since))
      .groupBy(ingestLog.result);
    const n = (r: string[]) => rows.filter((x) => r.includes(x.result)).reduce((s, x) => s + x.n, 0);
    return { ok: true, lastIngestAt: last?.at.toISOString() ?? null, receivedLast24h: n(['created', 'duplicate', 'updated', 'retracted']), rejectedLast24h: n(['rejected']) };
  }
}
