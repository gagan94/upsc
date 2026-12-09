import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { articles, syllabusNodes } from '../db/schema';
import { noteSources, notebooks, userNotes, type NoteDoc, type NoteNode } from '../db/schema/notes';
import { NotebooksService, MAINS_ENRICHMENT } from './notebooks.service';
import { NoteDetail, NotesService } from './notes.service';

export const MAX_QUOTE_CHARS = 1500;
export const MAX_QUOTED_WORDS = 1000;
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
const words = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);
const blockTextOf = (b: { type: string; text?: string; items?: string[] }): string => (b.type === 'list' ? (b.items ?? []).join('\n') : (b.text ?? ''));

export interface FromSourceInput {
  sourceType: 'article';
  sourceId: string;
  mode: 'passage' | 'reference';
  anchor?: { blockId: string; start: number; end: number };
  quote?: string;
  target?: { noteId: string } | { new: { title?: string; notebookId?: string; tags?: string[] } };
}
export interface NoteSourceView {
  id: string;
  sourceType: 'article';
  sourceId: string;
  anchor: { blockId: string; start: number; end: number } | null;
  quote: string | null;
  snapshot: { title: string; source: string; publishedAt: string; url: string | null; isSample: boolean };
  status: 'ok' | 'changed' | 'unavailable';
  capturedAt: string;
}

const para = (text: string, marks?: NoteNode['marks']): NoteNode => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const SOURCE_NAMES: Record<string, string> = { the_hindu: 'The Hindu', indian_express: 'The Indian Express', pib: 'PIB', other: 'Other source' };

/** Keeps note sources honest and saves article passages into notes. */
@Injectable()
export class SourcesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notes: NotesService,
    private readonly books: NotebooksService,
  ) {}

  /** A correction: sources whose saved quote no longer occurs in the article are marked `changed` (the quote is kept). */
  async markChanged(articleId: string, newBodyText: string | null): Promise<number> {
    const rows = await this.db.select().from(noteSources).where(and(eq(noteSources.sourceId, articleId), eq(noteSources.status, 'ok')));
    const hay = norm(newBodyText ?? '');
    let n = 0;
    for (const r of rows) {
      if (r.quote && !hay.includes(norm(r.quote))) {
        await this.db.update(noteSources).set({ status: 'changed' }).where(eq(noteSources.id, r.id));
        n++;
      }
    }
    return n;
  }

  /** A withdrawal: every source of the article becomes `unavailable`; quotes stay. */
  async markUnavailable(articleId: string): Promise<void> {
    await this.db.update(noteSources).set({ status: 'unavailable' }).where(eq(noteSources.sourceId, articleId));
  }

  async listFor(userId: string, noteId: string): Promise<NoteSourceView[]> {
    const rows = await this.db
      .select({ s: noteSources })
      .from(noteSources)
      .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
      .where(and(eq(noteSources.noteId, noteId), eq(userNotes.userId, userId)))
      .orderBy(asc(noteSources.capturedAt));
    return rows.map(({ s }) => ({ id: s.id, sourceType: s.sourceType, sourceId: s.sourceId, anchor: s.anchor ?? null, quote: s.quote, snapshot: s.snapshot, status: s.status, capturedAt: s.capturedAt.toISOString() }));
  }

  async keep(userId: string, noteId: string, sourceId: string): Promise<void> {
    await this.notes.get(userId, noteId); // 404 unless the caller owns it
    const rows = await this.db.update(noteSources).set({ status: 'ok' }).where(and(eq(noteSources.id, sourceId), eq(noteSources.noteId, noteId), eq(noteSources.status, 'changed'))).returning({ id: noteSources.id });
    if (!rows.length) throw new AppError(404, 'not_found', 'Source not found or not changed');
  }

  private async notebookFor(userId: string, subjectIds: string[]): Promise<{ notebookId: string; nodeId: string | null }> {
    await this.books.ensureDefaults(userId);
    if (subjectIds.length) {
      const [b] = await this.db.select().from(notebooks).where(and(eq(notebooks.userId, userId), inArray(notebooks.syllabusNodeId, subjectIds))).orderBy(asc(notebooks.position)).limit(1);
      if (b) return { notebookId: b.id, nodeId: b.syllabusNodeId };
      const nodes = await this.db.select({ slug: syllabusNodes.slug, id: syllabusNodes.id }).from(syllabusNodes).where(inArray(syllabusNodes.id, subjectIds));
      const mains = nodes.find((n) => n.slug.startsWith('mains'));
      if (mains) {
        const [m] = await this.db.select().from(notebooks).where(and(eq(notebooks.userId, userId), eq(notebooks.name, MAINS_ENRICHMENT)));
        if (m) return { notebookId: m.id, nodeId: mains.id };
      }
    }
    return { notebookId: await this.books.unfiledId(userId), nodeId: null };
  }

  async saveFromSource(userId: string, input: FromSourceInput): Promise<{ note: NoteDetail & { sources: NoteSourceView[] }; duplicate: boolean }> {
    const [a] = await this.db.select().from(articles).where(eq(articles.id, input.sourceId));
    if (!a) throw new AppError(404, 'not_found', 'Article not found');
    if (a.status === 'retracted') throw new AppError(409, 'source_unavailable', 'This article was withdrawn by the source');
    const passage = input.mode === 'passage';
    let quote: string | null = null;
    let anchorHash = 'ref';
    if (passage) {
      if (!input.anchor || !input.quote) throw new AppError(400, 'validation_failed', 'anchor and quote are required for a passage');
      if (!a.redistributionAllowed || !a.bodyBlocks) throw new AppError(409, 'excerpt_not_allowed', 'This article cannot be excerpted');
      const block = a.bodyBlocks.find((b) => b.id === input.anchor!.blockId);
      const text = block ? blockTextOf(block) : '';
      const { start, end } = input.anchor;
      if (!block || start < 0 || end <= start || end > text.length || !norm(text.slice(start, end)).includes(norm(input.quote))) {
        throw new AppError(422, 'quote_not_in_source', 'The quote does not match the article');
      }
      quote = input.quote.trim();
      anchorHash = `${input.anchor.blockId}:${start}:${end}`;
    }

    const duplicateOf = async (noteId?: string): Promise<string | null> => {
      const rows = await this.db
        .select({ noteId: noteSources.noteId })
        .from(noteSources)
        .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
        .where(and(eq(noteSources.sourceId, a.id), eq(noteSources.anchorHash, anchorHash), eq(userNotes.userId, userId), isNull(userNotes.deletedAt), ...(noteId ? [eq(noteSources.noteId, noteId)] : [])))
        .limit(1);
      return rows[0]?.noteId ?? null;
    };
    const existingNoteId = input.target && 'noteId' in input.target ? input.target.noteId : undefined;
    const dup = await duplicateOf(existingNoteId);
    if (dup) return { note: await this.withSources(userId, dup), duplicate: true };

    if (quote && existingNoteId) {
      const prior = await this.db.select({ quote: noteSources.quote }).from(noteSources).where(eq(noteSources.noteId, existingNoteId));
      if (prior.reduce((s, r) => s + words(r.quote ?? ''), 0) + words(quote) > MAX_QUOTED_WORDS) {
        throw new AppError(422, 'excerpt_limit', `A note can quote at most ${MAX_QUOTED_WORDS} words`);
      }
    } else if (quote && words(quote) > MAX_QUOTED_WORDS) {
      throw new AppError(422, 'excerpt_limit', `A note can quote at most ${MAX_QUOTED_WORDS} words`);
    }

    const date = a.publishedAt.toISOString().slice(0, 10);
    const attribution = `Source: ${a.title} — ${SOURCE_NAMES[a.source] ?? a.source}, ${date}${a.isSample ? ' (sample article)' : ''}`;
    const added: NoteNode[] = [...(quote ? [{ type: 'blockquote', content: [para(quote)] } as NoteNode] : []), para(attribution, [{ type: 'italic' }])];

    let noteId: string;
    if (existingNoteId) {
      const cur = await this.notes.get(userId, existingNoteId);
      if (cur.deletedAt) throw new AppError(404, 'not_found', 'Note not found');
      const doc: NoteDoc = { type: 'doc', content: [...cur.doc.content.filter((n) => !(n.type === 'paragraph' && !n.content)), ...added] };
      await this.notes.update(userId, existingNoteId, { version: cur.version, doc });
      noteId = existingNoteId;
    } else {
      const t = input.target && 'new' in input.target ? input.target.new : {};
      const place = t.notebookId ? { notebookId: t.notebookId, nodeId: null } : await this.notebookFor(userId, a.subjectIds);
      const created = await this.notes.create(userId, {
        title: t.title ?? a.title.slice(0, 200),
        notebookId: place.notebookId,
        syllabusNodeId: place.nodeId,
        tags: t.tags ?? ['current-affairs'],
        doc: { type: 'doc', content: added },
        kind: 'source_excerpt',
      });
      noteId = created.id;
    }
    await this.db.insert(noteSources).values({
      id: newId(),
      noteId,
      sourceType: 'article',
      sourceId: a.id,
      anchor: passage ? input.anchor! : null,
      anchorHash,
      quote,
      snapshot: { title: a.title, source: a.source, publishedAt: a.publishedAt.toISOString(), url: a.isSample ? null : a.url, isSample: a.isSample },
    });
    return { note: await this.withSources(userId, noteId), duplicate: false };
  }

  async withSources(userId: string, noteId: string): Promise<NoteDetail & { sources: NoteSourceView[] }> {
    return { ...(await this.notes.get(userId, noteId)), sources: await this.listFor(userId, noteId) };
  }
}
