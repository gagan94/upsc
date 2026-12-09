import { readFileSync } from 'fs';
import { join } from 'path';
import { and, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { addDaysISO, dayRange, localDateOf, weekRange } from '../common/dates';
import type { Db } from '../db/db.module';
import {
  articleAnalysis, articleSyllabusMap, articles, digestItems, digests, syllabusNodes, userArticleState, users,
  type Block,
} from '../db/schema';
import { notebooks, noteSources, userNotes, type NoteDoc } from '../db/schema/notes';
import { blocksToText, clip, normaliseBody, readMinutes } from '../affairs/blocks';
import { mapToSyllabus } from '../affairs/mapper';
import { docToText } from '../notes/doc';
import { NotebooksService } from '../notes/notebooks.service';
import { seedId } from './ids';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

const IST = 'Asia/Kolkata';
const read = <T>(f: string): T => JSON.parse(readFileSync(join(__dirname, '../../seed-data', f), 'utf8')) as T;

export interface ArticleSeed {
  slug: string;
  source: 'the_hindu' | 'indian_express' | 'pib' | 'other';
  title: string;
  publishedOffsetDays: number;
  publishedTimeIST: string;
  summary: string;
  tags: string[];
  hints?: { syllabusSlugs?: string[]; examUse?: ('prelims' | 'mains')[]; gsPapers?: string[]; prelimsPoints?: string[]; mainsAngles?: string[] };
  text: string;
  status?: 'published' | 'needs_review' | 'retracted';
  redistributionAllowed?: boolean;
}

export const loadArticles = (): ArticleSeed[] => read<ArticleSeed[]>('articles.json');
export const articleSeedId = (slug: string): string => seedId(`article:${slug}`);
export const articleIds = (): string[] => loadArticles().map((a) => articleSeedId(a.slug));
const EXCERPT_NOTE = seedId('note:finance-commission-excerpt');

/** Instant for "N days from today (IST) at HH:MM IST". */
export function publishedAt(now: Date, offsetDays: number, time: string): Date {
  return new Date(`${addDaysISO(localDateOf(now, IST), offsetDays)}T${time}:00+05:30`);
}

/**
 * Sample current-affairs articles (original explanatory text, labelled as samples), two weekly digests and the demo
 * student's reading state. Re-seeding refreshes content and dates but never overwrites an editor's mapping, a
 * verification, a retraction or a draft digest.
 */
export async function seedAffairs(db: Db, ctx: SeedContext): Promise<void> {
  const now = ctx.now ?? new Date();
  const keywords = read<Record<string, string[]>>('mapping-keywords.json');
  const nodes = await db.select({ id: syllabusNodes.id, slug: syllabusNodes.slug }).from(syllabusNodes);
  const nodeId = new Map(nodes.map((n) => [n.slug, n.id]));
  const known = new Set(nodeId.keys());

  for (const a of loadArticles()) {
    const id = articleSeedId(a.slug);
    const blocks: Block[] = normaliseBody({ text: a.text });
    const bodyText = blocksToText(blocks);
    const mapped = mapToSyllabus({ title: a.title, summary: a.summary, text: a.text, hints: a.hints }, keywords, known);
    const top = mapped.nodes[0];
    const status = a.status ?? (top && top.confidence >= 0.7 ? 'published' : 'needs_review');
    const content = {
      title: a.title,
      publishedAt: publishedAt(now, a.publishedOffsetDays, a.publishedTimeIST),
      bodyBlocks: a.redistributionAllowed === false ? null : blocks,
      bodyText: a.redistributionAllowed === false ? null : bodyText,
      summary: a.summary,
      brief: clip(a.summary || (blocks.find((b) => b.type === 'paragraph')?.text ?? ''), 220),
      tags: a.tags,
      readMinutes: readMinutes(bodyText),
      updatedAt: now,
    };
    const mapping = {
      gsPapers: mapped.gsPapers,
      subjectIds: mapped.nodes.map((n) => nodeId.get(n.slug)!),
      examUse: mapped.examUse,
    };
    const [existing] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, id));
    const editorMapped = existing
      ? (await db.select().from(articleSyllabusMap).where(and(eq(articleSyllabusMap.articleId, id), eq(articleSyllabusMap.origin, 'editor')))).length > 0
      : false;
    if (!existing) {
      await db.insert(articles).values({
        id,
        source: a.source,
        sourceArticleId: `sample-${a.slug}`,
        url: null,
        language: 'en',
        redistributionAllowed: a.redistributionAllowed ?? true,
        status,
        retractReason: status === 'retracted' ? 'Withdrawn: duplicate of another explainer' : null,
        retractedAt: status === 'retracted' ? content.publishedAt : null,
        verificationStatus: 'platform_sample',
        isSample: true,
        ...content,
        ...mapping,
      });
    } else {
      await db.update(articles).set(editorMapped ? content : { ...content, ...mapping }).where(eq(articles.id, id));
    }
    if (!editorMapped) {
      await db.delete(articleSyllabusMap).where(eq(articleSyllabusMap.articleId, id));
      if (mapped.nodes.length) {
        await db.insert(articleSyllabusMap).values(
          mapped.nodes.map((n) => ({ articleId: id, syllabusNodeId: nodeId.get(n.slug)!, examUse: n.examUse, confidence: n.confidence, origin: n.origin })),
        );
      }
    }
    const an = { prelimsPoints: a.hints?.prelimsPoints ?? [], mainsAngles: a.hints?.mainsAngles ?? [], origin: 'producer' as const };
    await db.insert(articleAnalysis).values({ articleId: id, ...an }).onConflictDoUpdate({ target: articleAnalysis.articleId, set: an, setWhere: ne(articleAnalysis.origin, 'editor') });
  }

  await seedDigests(db, now);
  await seedStudentState(db, now);
}

async function seedDigests(db: Db, now: Date): Promise<void> {
  const today = localDateOf(now, IST);
  const thisMonday = localDateOf(weekRange(today, IST, 'monday').start, IST);
  const weeks = [
    { monday: addDaysISO(thisMonday, -7), status: 'published' as const },
    { monday: thisMonday, status: 'draft' as const },
  ];
  const seeded = articleIds();
  for (const w of weeks) {
    const sunday = addDaysISO(w.monday, 6);
    const title = `${w.monday.slice(8, 10)} ${MON[Number(w.monday.slice(5, 7)) - 1]}–${sunday.slice(8, 10)} ${MON[Number(sunday.slice(5, 7)) - 1]}`;
    const inserted = await db
      .insert(digests)
      .values({ id: seedId(`digest:${w.monday}`), kind: 'weekly', periodStart: w.monday, periodEnd: sunday, status: w.status, title, publishedAt: w.status === 'published' ? now : null })
      .onConflictDoNothing()
      .returning({ id: digests.id });
    if (!inserted.length) continue; // an existing digest (maybe edited or published by an editor) is left alone
    const rows = await db
      .select({ id: articles.id, gs: articles.gsPapers })
      .from(articles)
      .where(and(inArray(articles.id, seeded), inArray(articles.status, ['published', 'needs_review']), gte(articles.publishedAt, dayRange(w.monday, IST).start), lt(articles.publishedAt, dayRange(sunday, IST).end)));
    if (rows.length) {
      await db.insert(digestItems).values(rows.map((r, i) => ({ digestId: inserted[0].id, articleId: r.id, groupKey: ['GS1', 'GS2', 'GS3', 'GS4', 'Prelims', 'CSAT', 'Essay'].includes(r.gs[0] ?? '') ? r.gs[0] : 'Other', position: i })));
    }
  }
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function seedStudentState(db: Db, now: Date): Promise<void> {
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return;
  const first = loadArticles()[0];
  const firstId = articleSeedId(first.slug);
  const quote = `${first.text.split('. ')[0]}.`;
  const states: { slug: string; set: Partial<typeof userArticleState.$inferInsert> }[] = [
    { slug: 'finance-commission-transfers', set: { readAt: now, lastPosition: 1, highlights: [{ id: seedId('highlight:fc-1'), blockId: 'b1', start: 0, end: quote.length, quote, createdAt: now.toISOString() }] } },
    { slug: 'proportionality-test', set: { readAt: now, lastPosition: 1 } },
    { slug: 'inflation-target-band', set: { bookmarkedAt: now } },
    { slug: 'withdrawn-duplicate-item', set: { bookmarkedAt: now } },
  ];
  for (const s of states) {
    await db.insert(userArticleState).values({ userId: student.id, articleId: articleSeedId(s.slug), ...s.set }).onConflictDoNothing();
  }
  await new NotebooksService(db).ensureDefaults(student.id);
  const [polity] = await db.select().from(notebooks).where(and(eq(notebooks.userId, student.id), eq(notebooks.name, 'Indian Polity')));
  if (!polity) return;
  const doc: NoteDoc = {
    type: 'doc',
    content: [
      { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: quote }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Source: ${first.title} — The Hindu, ${publishedAt(now, first.publishedOffsetDays, first.publishedTimeIST).toISOString().slice(0, 10)} (sample article)`, marks: [{ type: 'italic' }] }] },
    ],
  };
  const inserted = await db
    .insert(userNotes)
    .values({ id: EXCERPT_NOTE, userId: student.id, notebookId: polity.id, kind: 'source_excerpt', title: first.title, bodyDoc: doc, bodyText: docToText(doc), tags: ['current-affairs', 'sample'], createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning({ id: userNotes.id });
  if (inserted.length) {
    await db.insert(noteSources).values({
      id: seedId('note-source:finance-commission-excerpt'),
      noteId: EXCERPT_NOTE,
      sourceId: firstId,
      anchor: { blockId: 'b1', start: 0, end: quote.length },
      anchorHash: `b1:0:${quote.length}`,
      quote,
      snapshot: { title: first.title, source: first.source, publishedAt: publishedAt(now, first.publishedOffsetDays, first.publishedTimeIST).toISOString(), url: null, isSample: true },
    }).onConflictDoNothing();
  }
}
