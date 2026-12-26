import { Inject, Injectable } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { syllabusNodes } from '../db/schema';
import { noteSections, noteSources, userNotes, type NoteDoc } from '../db/schema/notes';
import { docToText, emptyDoc, excerptIds } from './doc';
import { refreshNoteCache } from './note-cache';
import { loadSectionViews, type SectionView } from './note-views';
import { reindexSection } from './search-indexer';

export const MAX_SECTIONS = 50;
export const MAX_NOTE_CHARS = 500_000;
export const DEFAULT_SECTION_TITLE = 'Section';

export interface NewSection {
  title?: string;
  syllabusNodeId?: string | null;
  afterSectionId?: string;
}
export interface SectionPatch {
  version: number;
  title?: string;
  doc?: NoteDoc;
  syllabusNodeId?: string | null;
}

type Row = typeof noteSections.$inferSelect;

@Injectable()
export class SectionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async checkNode(ex: Db, id: string | null | undefined): Promise<void> {
    if (!id) return;
    const [n] = await ex.select({ id: syllabusNodes.id }).from(syllabusNodes).where(eq(syllabusNodes.id, id));
    if (!n) throw new AppError(400, 'validation_failed', 'syllabusNodeId: unknown syllabus node');
  }

  /** The caller's live note, locked for the rest of the transaction so section writes on one note are serialised. */
  private async lockNote(ex: Db, userId: string, noteId: string): Promise<void> {
    const [n] = await ex
      .select({ id: userNotes.id })
      .from(userNotes)
      .where(and(eq(userNotes.id, noteId), eq(userNotes.userId, userId), isNull(userNotes.deletedAt)))
      .for('update');
    if (!n) throw new AppError(404, 'not_found', 'Note not found');
  }

  private async loadSection(ex: Db, noteId: string, sectionId: string, deleted = false): Promise<Row> {
    const [s] = await ex
      .select()
      .from(noteSections)
      .where(
        and(
          eq(noteSections.id, sectionId),
          eq(noteSections.noteId, noteId),
          deleted ? sql`${noteSections.deletedAt} is not null` : isNull(noteSections.deletedAt),
        ),
      );
    if (!s) throw new AppError(404, 'not_found', 'Section not found');
    return s;
  }

  private async view(ex: Db, noteId: string, sectionId: string): Promise<SectionView> {
    const [v] = await loadSectionViews(ex, noteId, [sectionId]);
    return v;
  }

  private async conflict(ex: Db, noteId: string, sectionId: string): Promise<AppError> {
    return new AppError(409, 'version_conflict', 'This section changed elsewhere', { current: await this.view(ex, noteId, sectionId) });
  }

  /** Renumbers live sections 0..n-1 in their current order. */
  private async compact(ex: Db, noteId: string): Promise<void> {
    await ex.execute(sql`
      UPDATE notes.note_sections s SET position = r.rn
      FROM (SELECT id, row_number() OVER (ORDER BY position, created_at, id) - 1 AS rn
            FROM notes.note_sections WHERE note_id = ${noteId} AND deleted_at IS NULL) r
      WHERE s.id = r.id AND s.position <> r.rn`);
  }

  private async noteChars(ex: Db, noteId: string, excludeSectionId?: string): Promise<number> {
    const [r] = await ex
      .select({
        n: sql<number>`coalesce(sum(length(${noteSections.bodyText})), 0)`,
      })
      .from(noteSections)
      .where(
        and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt), excludeSectionId ? sql`${noteSections.id} <> ${excludeSectionId}` : sql`true`),
      );
    return Number(r.n);
  }

  async add(userId: string, noteId: string, input: NewSection): Promise<SectionView> {
    const id = newId();
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await this.lockNote(t, userId, noteId);
      await this.checkNode(t, input.syllabusNodeId);
      const live = await t
        .select()
        .from(noteSections)
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)))
        .orderBy(asc(noteSections.position));
      if (live.length >= MAX_SECTIONS) throw new AppError(409, 'limit_reached', `A note can have at most ${MAX_SECTIONS} sections`);
      let position = live.length;
      if (input.afterSectionId) {
        const after = live.find((s) => s.id === input.afterSectionId);
        if (!after) throw new AppError(404, 'not_found', 'Section not found');
        position = after.position + 1;
        await t
          .update(noteSections)
          .set({ position: sql`${noteSections.position} + 1` })
          .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt), gt(noteSections.position, after.position)));
      }
      await t.insert(noteSections).values({
        id,
        noteId,
        title: input.title?.trim() || `${DEFAULT_SECTION_TITLE} ${live.length + 1}`,
        position,
        bodyDoc: emptyDoc(),
        syllabusNodeId: input.syllabusNodeId ?? null,
      });
      await reindexSection(t, id);
      await refreshNoteCache(t, noteId, true);
    });
    return this.view(this.db, noteId, id);
  }

  async update(userId: string, noteId: string, sectionId: string, patch: SectionPatch): Promise<SectionView> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await this.lockNote(t, userId, noteId);
      const current = await this.loadSection(t, noteId, sectionId);
      if (patch.version !== current.version) throw await this.conflict(t, noteId, sectionId);
      await this.checkNode(t, patch.syllabusNodeId);
      const set: Partial<typeof noteSections.$inferInsert> = {};
      if (patch.title !== undefined && patch.title.trim() !== current.title) set.title = patch.title.trim();
      if (patch.syllabusNodeId !== undefined && patch.syllabusNodeId !== current.syllabusNodeId) set.syllabusNodeId = patch.syllabusNodeId;
      let removedSources: string[] = [];
      if (patch.doc !== undefined && !isDeepStrictEqual(patch.doc, current.bodyDoc)) {
        const owned = await t
          .select({ id: noteSources.id })
          .from(noteSources)
          .where(and(eq(noteSources.sectionId, sectionId), eq(noteSources.noteId, noteId)));
        const ownedIds = new Set(owned.map((o) => o.id));
        const inDoc = excerptIds(patch.doc);
        if (inDoc.some((x) => !ownedIds.has(x))) throw new AppError(400, 'validation_failed', 'doc: unknown saved excerpt');
        if (new Set(inDoc).size !== inDoc.length) throw new AppError(400, 'validation_failed', 'doc: a saved excerpt can appear only once');
        removedSources = [...ownedIds].filter((x) => !inDoc.includes(x));
        const text = docToText(patch.doc);
        if ((await this.noteChars(t, noteId, sectionId)) + text.length > MAX_NOTE_CHARS) throw new AppError(400, 'validation_failed', 'Note is too long');
        set.bodyDoc = patch.doc;
        set.bodyText = text;
      }
      if (!Object.keys(set).length) return this.view(t, noteId, sectionId);
      const updated = await t
        .update(noteSections)
        .set({ ...set, version: current.version + 1, updatedAt: new Date() })
        .where(and(eq(noteSections.id, sectionId), eq(noteSections.version, current.version), isNull(noteSections.deletedAt)))
        .returning({ id: noteSections.id });
      if (!updated.length) throw await this.conflict(t, noteId, sectionId);
      // An excerpt block the user deleted from the text is removed together with its saved source.
      if (removedSources.length) await t.delete(noteSources).where(inArray(noteSources.id, removedSources));
      await reindexSection(t, sectionId);
      await refreshNoteCache(t, noteId, true);
      return this.view(t, noteId, sectionId);
    });
  }

  /** Puts the live sections in the given order. `ids` must be exactly the note's live sections. */
  async reorder(userId: string, noteId: string, ids: string[]): Promise<SectionView[]> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await this.lockNote(t, userId, noteId);
      const live = await t
        .select({ id: noteSections.id })
        .from(noteSections)
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)));
      const liveIds = new Set(live.map((s) => s.id));
      if (new Set(ids).size !== ids.length || ids.length !== liveIds.size || ids.some((i) => !liveIds.has(i))) {
        throw new AppError(409, 'conflict', 'The sections changed elsewhere. Reload the note and try again.');
      }
      for (const [position, id] of ids.entries()) await t.update(noteSections).set({ position }).where(eq(noteSections.id, id));
      await refreshNoteCache(t, noteId, true);
      return loadSectionViews(t, noteId);
    });
  }

  /** Soft delete (the web offers Undo). A note always keeps at least one section. */
  async remove(userId: string, noteId: string, sectionId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await this.lockNote(t, userId, noteId);
      await this.loadSection(t, noteId, sectionId);
      const live = await t
        .select({ id: noteSections.id })
        .from(noteSections)
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)));
      if (live.length <= 1) throw new AppError(409, 'last_section', 'A note needs at least one section');
      await t.update(noteSections).set({ deletedAt: new Date() }).where(eq(noteSections.id, sectionId));
      await reindexSection(t, sectionId);
      await this.compact(t, noteId);
      await refreshNoteCache(t, noteId, true);
    });
  }

  async restore(userId: string, noteId: string, sectionId: string): Promise<SectionView> {
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await this.lockNote(t, userId, noteId);
      const s = await this.loadSection(t, noteId, sectionId, true);
      const live = await t
        .select({ id: noteSections.id })
        .from(noteSections)
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)));
      if (live.length >= MAX_SECTIONS) throw new AppError(409, 'limit_reached', `A note can have at most ${MAX_SECTIONS} sections`);
      // Back to where it was: make room at its old position, then renumber.
      await t
        .update(noteSections)
        .set({ position: sql`${noteSections.position} + 1` })
        .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt), sql`${noteSections.position} >= ${s.position}`));
      await t.update(noteSections).set({ deletedAt: null, updatedAt: new Date() }).where(eq(noteSections.id, sectionId));
      await this.compact(t, noteId);
      await reindexSection(t, sectionId);
      await refreshNoteCache(t, noteId, true);
    });
    return this.view(this.db, noteId, sectionId);
  }
}
