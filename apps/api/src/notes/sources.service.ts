import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import { EntitlementsService } from '../billing/entitlements.service';
import type { FeatureKey } from '../billing/feature-keys';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { noteSections, noteSources, userNotes, type NoteDoc, type NoteNode } from '../db/schema/notes';
import { appendNodes, docToText, emptyDoc, removeExcerpt } from './doc';
import { blockAt, countWords, loadLessonForSource, locateQuote, MAX_QUOTE_WORDS, sectionOfBlock, sha256, type LessonForSource } from './lesson-source';
import { NotebooksService } from './notebooks.service';
import { refreshNoteCache } from './note-cache';
import { resolveTopics, sourceView, type SourceView } from './note-views';
import { reindexNote, reindexSection } from './search-indexer';
import { MAX_SECTIONS } from './sections.service';

export interface FromSourceInput {
  source: { type: 'lesson'; activityId: string; blockId: string; start: number; end: number; quote: string };
  target: { noteId: string } | { newNote: { title: string; notebookId?: string } };
  section: { sectionId: string } | { newSection: { title: string } };
  comment?: string;
  tags?: string[];
}

export interface FromSourceResult {
  note: { id: string; title: string };
  section: { id: string; title: string; version: number };
  source: { id: string };
  openUrl: string;
}

export interface TargetSection {
  id: string;
  title: string;
  topic: { id: string; title: string } | null;
}
export interface TargetNote {
  id: string;
  title: string;
  updatedAt: string;
  sections: TargetSection[];
}

const MAX_TAGS = 10;
const paragraph = (text: string): NoteNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const openUrl = (noteId: string, sectionId: string, sourceId?: string): string =>
  `/notes/${noteId}?section=${sectionId}${sourceId ? `&source=${sourceId}` : ''}`;

@Injectable()
export class SourcesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly books: NotebooksService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Loads a quotable lesson: 404 when it is missing or unpublished, 402 when its subject needs a plan the user lacks. */
  private async quotableLesson(ex: Db, userId: string, activityId: string): Promise<LessonForSource> {
    const lesson = await loadLessonForSource(ex, activityId);
    if (!lesson) throw new AppError(404, 'not_found', 'Lesson not found');
    if (lesson.subject.entitlementKey) {
      const r = await this.entitlements.check(userId, lesson.subject.entitlementKey as FeatureKey, 0);
      if (!r.allowed) throw new AppError(402, 'entitlement_required', 'This lesson is not part of your plan');
    }
    return lesson;
  }

  private snapshot(lesson: LessonForSource, blockIndex: number) {
    const section = sectionOfBlock(lesson, blockIndex);
    return {
      lessonTitle: lesson.title,
      moduleId: lesson.module.id,
      moduleTitle: lesson.module.title,
      subjectNodeId: lesson.subject.syllabusNodeId,
      subjectTitle: lesson.subject.title,
      topicNodeId: lesson.topic?.id ?? null,
      topicTitle: lesson.topic?.title ?? null,
      lessonSectionIndex: section?.index ?? null,
      lessonSectionHeading: section?.heading ?? null,
    };
  }

  // ---- picker data -------------------------------------------------------------------------------------------

  private async targetNotes(ex: Db, userId: string, where: ReturnType<typeof and>, limit: number): Promise<TargetNote[]> {
    const notes = await ex
      .select({ id: userNotes.id, title: userNotes.title, topic: userNotes.syllabusNodeId, updatedAt: userNotes.updatedAt })
      .from(userNotes)
      .where(where)
      .orderBy(desc(userNotes.updatedAt), desc(userNotes.id))
      .limit(limit);
    if (!notes.length) return [];
    const secs = await ex
      .select({ id: noteSections.id, noteId: noteSections.noteId, title: noteSections.title, topic: noteSections.syllabusNodeId })
      .from(noteSections)
      .where(
        and(
          inArray(
            noteSections.noteId,
            notes.map((n) => n.id),
          ),
          isNull(noteSections.deletedAt),
        ),
      )
      .orderBy(asc(noteSections.position));
    const topics = await resolveTopics(ex, [...secs.map((s) => s.topic ?? notes.find((n) => n.id === s.noteId)?.topic), ...notes.map((n) => n.topic)]);
    return notes.map((n) => ({
      id: n.id,
      title: n.title,
      updatedAt: n.updatedAt.toISOString(),
      sections: secs
        .filter((s) => s.noteId === n.id)
        .map((s) => {
          const t = topics.get((s.topic ?? n.topic) as string);
          return { id: s.id, title: s.title, topic: t ? { id: t.id, title: t.title } : null };
        }),
    }));
  }

  /** What the "Save to notes" picker needs for one lesson. `q` filters the note list by title. */
  async saveTargets(userId: string, activityId: string, q?: string) {
    const lesson = await this.quotableLesson(this.db, userId, activityId);
    const live = and(eq(userNotes.userId, userId), isNull(userNotes.deletedAt));
    const title = q?.trim();
    const recentNotes = await this.targetNotes(this.db, userId, title ? and(live, ilike(userNotes.title, `%${title.replace(/[%_\\]/g, '\\$&')}%`)) : live, 8);
    const linkedIds = (
      await this.db
        .selectDistinct({ id: noteSources.noteId })
        .from(noteSources)
        .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
        .where(and(eq(noteSources.userId, userId), eq(noteSources.sourceId, activityId), isNull(userNotes.deletedAt)))
    ).map((r) => r.id);
    const notesLinkedToThisLesson = linkedIds.length ? await this.targetNotes(this.db, userId, and(live, inArray(userNotes.id, linkedIds)), 8) : [];
    return {
      lesson: { id: lesson.id, title: lesson.title, topic: lesson.topic, subject: { id: lesson.subject.syllabusNodeId, title: lesson.subject.title } },
      recentNotes,
      notesLinkedToThisLesson,
      suggested: await this.suggest(userId, lesson),
    };
  }

  /** Section whose topic is the lesson's topic (latest edited first), else the last section the user saved into. */
  private async suggest(userId: string, lesson: LessonForSource): Promise<{ noteId: string; sectionId: string } | null> {
    if (lesson.topic) {
      const [m] = await this.db
        .select({ noteId: noteSections.noteId, sectionId: noteSections.id })
        .from(noteSections)
        .innerJoin(userNotes, eq(userNotes.id, noteSections.noteId))
        .where(
          and(
            eq(userNotes.userId, userId),
            isNull(userNotes.deletedAt),
            isNull(noteSections.deletedAt),
            sql`coalesce(${noteSections.syllabusNodeId}, ${userNotes.syllabusNodeId}) = ${lesson.topic.id}`,
          ),
        )
        .orderBy(desc(noteSections.updatedAt))
        .limit(1);
      if (m) return m;
    }
    const [last] = await this.db
      .select({ noteId: noteSources.noteId, sectionId: noteSources.sectionId })
      .from(noteSources)
      .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
      .innerJoin(noteSections, eq(noteSections.id, noteSources.sectionId))
      .where(and(eq(noteSources.userId, userId), isNull(userNotes.deletedAt), isNull(noteSections.deletedAt)))
      .orderBy(desc(noteSources.capturedAt))
      .limit(1);
    return last ?? null;
  }

  // ---- save ----------------------------------------------------------------------------------------------------

  async fromSource(userId: string, input: FromSourceInput): Promise<FromSourceResult> {
    const { source } = input;
    const quote = source.quote.trim();
    if (!quote) throw new AppError(422, 'quote_empty', 'Select some text to save');
    if (countWords(quote) > MAX_QUOTE_WORDS) throw new AppError(422, 'quote_too_long', `You can save at most ${MAX_QUOTE_WORDS} words at a time`);
    const lesson = await this.quotableLesson(this.db, userId, source.activityId);
    const block = blockAt(lesson, source.blockId);
    if (!block) throw new AppError(422, 'quote_mismatch', 'The selected text is not in this lesson');
    const pos = locateQuote(block.text, source.quote, source.start, source.end) ?? locateQuote(block.text, quote, source.start, source.end);
    if (!pos) throw new AppError(422, 'quote_mismatch', 'The lesson changed. Select the text again.');
    const stored = block.text.slice(pos.start, pos.end).trim();
    const newTarget = 'newNote' in input.target;
    if (newTarget && 'sectionId' in input.section) throw new AppError(400, 'validation_failed', 'section: a new note has no existing sections');
    const notebookId =
      'newNote' in input.target
        ? input.target.newNote.notebookId
          ? (await this.books.get(userId, input.target.newNote.notebookId)).id
          : await this.books.unfiledId(userId)
        : null;

    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      // Resolve the note (create it, or lock the existing one so saves into one note are serialised).
      let noteId: string;
      let noteTitle: string;
      if ('newNote' in input.target) {
        noteId = newId();
        noteTitle = input.target.newNote.title.trim() || lesson.title;
        await t
          .insert(userNotes)
          .values({ id: noteId, userId, notebookId: notebookId as string, title: noteTitle, syllabusNodeId: lesson.topic?.id ?? null, tags: [] });
        await t.insert(noteSections).values({ id: newId(), noteId, title: 'Section 1', position: 0, bodyDoc: emptyDoc() });
      } else {
        noteId = input.target.noteId;
        const [n] = await t
          .select({ id: userNotes.id, title: userNotes.title, tags: userNotes.tags })
          .from(userNotes)
          .where(and(eq(userNotes.id, noteId), eq(userNotes.userId, userId), isNull(userNotes.deletedAt)))
          .for('update');
        if (!n) throw new AppError(404, 'not_found', 'Note not found');
        noteTitle = n.title;
      }
      // Resolve the section.
      const live = await t
        .select()
        .from(noteSections)
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)))
        .orderBy(asc(noteSections.position));
      let section: typeof noteSections.$inferSelect;
      if ('sectionId' in input.section) {
        const found = live.find((s) => s.id === (input.section as { sectionId: string }).sectionId);
        if (!found) throw new AppError(404, 'not_found', 'Section not found');
        section = found;
      } else if (newTarget) {
        // A new note's first, empty section becomes the new section.
        section = live[0];
        const title = input.section.newSection.title.trim();
        if (title) await t.update(noteSections).set({ title }).where(eq(noteSections.id, section.id));
        section = { ...section, title: title || section.title };
      } else {
        if (live.length >= MAX_SECTIONS) throw new AppError(409, 'limit_reached', `A note can have at most ${MAX_SECTIONS} sections`);
        const id = newId();
        const title = input.section.newSection.title.trim() || lesson.topic?.title || lesson.title;
        await t.insert(noteSections).values({ id, noteId, title, position: live.length, bodyDoc: emptyDoc(), syllabusNodeId: lesson.topic?.id ?? null });
        [section] = await t.select().from(noteSections).where(eq(noteSections.id, id));
      }
      // Lock the section row, then re-read it (another save may have just changed it).
      const [locked] = await t.select().from(noteSections).where(eq(noteSections.id, section.id)).for('update');
      const quoteHash = sha256(stored);
      const [dup] = await t
        .select({ id: noteSources.id })
        .from(noteSources)
        .where(and(eq(noteSources.sectionId, locked.id), eq(noteSources.sourceId, lesson.id), eq(noteSources.quoteHash, quoteHash)));
      if (dup)
        throw new AppError(409, 'already_saved', 'This passage is already saved in that section', {
          openUrl: openUrl(noteId, locked.id, dup.id),
          sourceId: dup.id,
        });
      const sourceId = newId();
      await t.insert(noteSources).values({
        id: sourceId,
        userId,
        noteId,
        sectionId: locked.id,
        sourceType: 'lesson',
        sourceId: lesson.id,
        anchor: { blockId: source.blockId, start: pos.start, end: pos.end },
        quote: stored,
        quoteHash,
        sourceTextHash: sha256(block.text),
        ...this.snapshot(lesson, block.index),
      });
      const comment = input.comment?.trim();
      const nodes: NoteNode[] = [{ type: 'sourceExcerpt', attrs: { sourceId } }, ...(comment ? [paragraph(comment)] : [])];
      const doc: NoteDoc = appendNodes(locked.bodyDoc, nodes);
      await t
        .update(noteSections)
        .set({ bodyDoc: doc, bodyText: docToText(doc), version: locked.version + 1, updatedAt: new Date() })
        .where(eq(noteSections.id, locked.id));
      if (input.tags?.length) {
        const [n] = await t.select({ tags: userNotes.tags }).from(userNotes).where(eq(userNotes.id, noteId));
        const merged = [...new Set([...n.tags, ...input.tags.map((x) => x.trim()).filter(Boolean)])];
        if (merged.length > MAX_TAGS) throw new AppError(400, 'validation_failed', 'tags: a note can have at most 10 tags');
        await t.update(userNotes).set({ tags: merged }).where(eq(userNotes.id, noteId));
      }
      await refreshNoteCache(t, noteId, true);
      await reindexNote(t, noteId);
      await reindexSection(t, locked.id);
      const [saved] = await t.select({ version: noteSections.version, title: noteSections.title }).from(noteSections).where(eq(noteSections.id, locked.id));
      return {
        note: { id: noteId, title: noteTitle },
        section: { id: locked.id, title: saved.title, version: saved.version },
        source: { id: sourceId },
        openUrl: openUrl(noteId, locked.id, sourceId),
      };
    });
  }

  // ---- saved excerpts ------------------------------------------------------------------------------------------

  private async ownedSource(ex: Db, userId: string, noteId: string, sourceId: string) {
    const [row] = await ex
      .select({ s: noteSources })
      .from(noteSources)
      .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
      .innerJoin(noteSections, and(eq(noteSections.id, noteSources.sectionId), isNull(noteSections.deletedAt)))
      .where(and(eq(noteSources.id, sourceId), eq(noteSources.noteId, noteId), eq(userNotes.userId, userId), isNull(userNotes.deletedAt)));
    if (!row) throw new AppError(404, 'not_found', 'Saved excerpt not found');
    return row.s;
  }

  async list(userId: string, noteId: string): Promise<SourceView[]> {
    const [n] = await this.db
      .select({ id: userNotes.id })
      .from(userNotes)
      .where(and(eq(userNotes.id, noteId), eq(userNotes.userId, userId), isNull(userNotes.deletedAt)));
    if (!n) throw new AppError(404, 'not_found', 'Note not found');
    const rows = await this.db
      .select({ s: noteSources })
      .from(noteSources)
      .innerJoin(noteSections, and(eq(noteSections.id, noteSources.sectionId), isNull(noteSections.deletedAt)))
      .where(eq(noteSources.noteId, noteId))
      .orderBy(asc(noteSections.position), asc(noteSources.capturedAt));
    return rows.map((r) => sourceView(r.s));
  }

  /**
   * Compares a saved excerpt with the live lesson. `unavailable`: the lesson is gone or unpublished. `changed`: the saved words
   * are no longer in the lesson. Otherwise `ok` (and the anchor follows the text if it moved).
   */
  async check(userId: string, noteId: string, sourceId: string): Promise<{ source: SourceView; current: { text: string | null } }> {
    const s = await this.ownedSource(this.db, userId, noteId, sourceId);
    const lesson = await loadLessonForSource(this.db, s.sourceId);
    let status: 'ok' | 'changed' | 'unavailable' = 'unavailable';
    let anchor = s.anchor;
    let currentText: string | null = null;
    if (lesson) {
      const at = blockAt(lesson, s.anchor.blockId);
      currentText = at?.text ?? null;
      if (at && at.text.includes(s.quote)) {
        status = 'ok';
        const pos = locateQuote(at.text, s.quote, s.anchor.start, s.anchor.end);
        if (pos) anchor = { ...s.anchor, ...pos };
      } else {
        // The block may have moved: look for the quote in any other block.
        const moved = lesson.blocks.map((_, i) => blockAt(lesson, String(i))).find((b) => b && b.text.includes(s.quote));
        if (moved) {
          status = 'ok';
          currentText = moved.text;
          anchor = { blockId: String(moved.index), start: moved.text.indexOf(s.quote), end: moved.text.indexOf(s.quote) + s.quote.length };
        } else status = 'changed';
      }
    }
    const [row] = await this.db
      .update(noteSources)
      .set({ status, anchor, checkedAt: new Date(), ...(status === 'ok' && lesson && currentText != null ? { sourceTextHash: sha256(currentText) } : {}) })
      .where(eq(noteSources.id, s.id))
      .returning();
    return { source: sourceView(row), current: { text: status === 'changed' ? currentText : null } };
  }

  /**
   * After a source changed. `update` replaces the saved words with the lesson's current text of that block (the old words and
   * snapshot are kept in `previous`); `keep` accepts that the lesson moved on and keeps the user's words as they are.
   */
  async resolve(userId: string, noteId: string, sourceId: string, action: 'update' | 'keep'): Promise<SourceView> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const s = await this.ownedSource(t, userId, noteId, sourceId);
      if (s.status === 'ok') throw new AppError(409, 'conflict', 'This saved excerpt is up to date');
      if (action === 'keep') {
        const lesson = await loadLessonForSource(t, s.sourceId);
        const at = lesson ? blockAt(lesson, s.anchor.blockId) : null;
        const [row] = await t
          .update(noteSources)
          .set({ status: s.status === 'unavailable' ? 'unavailable' : 'ok', ...(at ? { sourceTextHash: sha256(at.text) } : {}), checkedAt: new Date() })
          .where(eq(noteSources.id, s.id))
          .returning();
        return sourceView(row);
      }
      if (s.status === 'unavailable') throw new AppError(409, 'conflict', 'The lesson is no longer available, so there is nothing to update from');
      const lesson = await this.quotableLesson(t, userId, s.sourceId);
      const at = blockAt(lesson, s.anchor.blockId);
      if (!at || !at.text.trim()) throw new AppError(409, 'conflict', 'The lesson no longer has text at that place');
      const quote = at.text.trim();
      if (countWords(quote) > MAX_QUOTE_WORDS) throw new AppError(422, 'quote_too_long', `You can save at most ${MAX_QUOTE_WORDS} words at a time`);
      const quoteHash = sha256(quote);
      const [dup] = await t
        .select({ id: noteSources.id })
        .from(noteSources)
        .where(and(eq(noteSources.sectionId, s.sectionId), eq(noteSources.sourceId, s.sourceId), eq(noteSources.quoteHash, quoteHash)));
      if (dup && dup.id !== s.id)
        throw new AppError(409, 'already_saved', 'The updated passage is already saved in that section', {
          openUrl: openUrl(noteId, s.sectionId, dup.id),
          sourceId: dup.id,
        });
      const previous = {
        quote: s.quote,
        quoteHash: s.quoteHash,
        anchor: s.anchor,
        lessonTitle: s.lessonTitle,
        moduleTitle: s.moduleTitle,
        subjectTitle: s.subjectTitle,
        topicTitle: s.topicTitle,
        lessonSectionIndex: s.lessonSectionIndex,
        lessonSectionHeading: s.lessonSectionHeading,
        replacedAt: new Date().toISOString(),
      };
      const [row] = await t
        .update(noteSources)
        .set({
          quote,
          quoteHash,
          anchor: { blockId: s.anchor.blockId, start: 0, end: at.text.length },
          sourceTextHash: sha256(at.text),
          ...this.snapshot(lesson, at.index),
          status: 'ok',
          previous,
          checkedAt: new Date(),
        })
        .where(eq(noteSources.id, s.id))
        .returning();
      await reindexSection(t, s.sectionId);
      return sourceView(row);
    });
  }

  /** Removes the saved excerpt from its section (the block and the stored passage). Bumps that section's version. */
  async remove(userId: string, noteId: string, sourceId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const s = await this.ownedSource(t, userId, noteId, sourceId);
      await t.select({ id: userNotes.id }).from(userNotes).where(eq(userNotes.id, noteId)).for('update');
      const [sec] = await t.select().from(noteSections).where(eq(noteSections.id, s.sectionId)).for('update');
      const doc = removeExcerpt(sec.bodyDoc, sourceId);
      await t
        .update(noteSections)
        .set({ bodyDoc: doc, bodyText: docToText(doc), version: sec.version + 1, updatedAt: new Date() })
        .where(eq(noteSections.id, sec.id));
      await t.delete(noteSources).where(eq(noteSources.id, sourceId));
      await reindexSection(t, sec.id);
      await refreshNoteCache(t, noteId, true);
    });
  }
}
