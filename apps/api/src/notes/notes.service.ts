import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, SQL } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { syllabusNodes } from '../db/schema';
import { notebooks, noteSections, noteSources, userNotes, type NoteDoc } from '../db/schema/notes';
import { docToText, emptyDoc, excerptIds, remapExcerpts } from './doc';
import { subjectsOfNodes } from '../catalog/syllabus';
import { NotebooksService } from './notebooks.service';
import { refreshNoteCache } from './note-cache';
import { loadSectionViews, resolveTopics, type SectionView, type TopicRef } from './note-views';
import { reindexNote, reindexNoteTitle } from './search-indexer';
import { purgeExpired } from './trash';
import { parseWordQuery, unitMatches } from './word-query';

type Row = typeof userNotes.$inferSelect;

export interface NoteCard {
  id: string;
  title: string;
  notebook: { id: string; name: string };
  syllabusNodeId: string | null;
  topic: TopicRef | null;
  /** Subject of the note's topic (the syllabus node of the subject), when it has one. */
  subject: { id: string; title: string } | null;
  tags: string[];
  snippet: string;
  sectionCount: number;
  sourceCount: number;
  pinned: boolean;
  updatedAt: string;
  deletedAt: string | null;
}
export interface NoteDetail extends Omit<NoteCard, 'snippet'> {
  /** Version of the note's own details (title, tags, notebook, topic, pin). Each section has its own version. */
  version: number;
  createdAt: string;
  sections: SectionView[];
}

export interface NewNote {
  title?: string;
  notebookId?: string;
  syllabusNodeId?: string | null;
  tags?: string[];
  /** Body of the first section. */
  doc?: NoteDoc;
}
export interface NotePatch {
  version: number;
  title?: string;
  tags?: string[];
  notebookId?: string;
  syllabusNodeId?: string | null;
  pinned?: boolean;
}
export interface ListQuery {
  notebook?: string;
  /** Syllabus node id of a subject. */
  subject?: string;
  /** Syllabus node id of a topic. */
  topic?: string;
  tag?: string;
  /** Only notes that contain saved excerpts. */
  hasSources?: boolean;
  q?: string;
  sort?: 'updated' | 'created' | 'title';
  deleted?: boolean;
  offset?: number;
  limit: number;
}

const MAX_TAGS = 10;
const owned = (userId: string, id: string) => and(eq(userNotes.id, id), eq(userNotes.userId, userId));

@Injectable()
export class NotesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly books: NotebooksService,
  ) {}

  private card(row: Row, notebookName: string, topics: Map<string, TopicRef>): Omit<NoteCard, 'snippet'> {
    const topic = row.syllabusNodeId ? (topics.get(row.syllabusNodeId) ?? null) : null;
    return {
      id: row.id,
      title: row.title,
      notebook: { id: row.notebookId, name: notebookName },
      syllabusNodeId: row.syllabusNodeId,
      topic,
      subject: topic?.subject ?? null,
      tags: row.tags,
      sectionCount: row.sectionCount,
      sourceCount: row.sourceCount,
      pinned: row.pinned,
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
  }

  private async detail(row: Row, notebookName: string, ex: Db = this.db): Promise<NoteDetail> {
    const topics = await resolveTopics(ex, [row.syllabusNodeId]);
    return {
      ...this.card(row, notebookName, topics),
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      sections: await loadSectionViews(ex, row.id),
    };
  }

  private async loadRow(userId: string, id: string, ex: Db = this.db): Promise<Row & { notebookName: string }> {
    const [r] = await ex
      .select({ n: userNotes, notebookName: notebooks.name })
      .from(userNotes)
      .innerJoin(notebooks, eq(notebooks.id, userNotes.notebookId))
      .where(owned(userId, id));
    if (!r) throw new AppError(404, 'not_found', 'Note not found');
    return { ...r.n, notebookName: r.notebookName };
  }

  private async checkNode(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const [n] = await this.db.select({ id: syllabusNodes.id }).from(syllabusNodes).where(eq(syllabusNodes.id, id));
    if (!n) throw new AppError(400, 'validation_failed', 'syllabusNodeId: unknown syllabus node');
  }

  /** A new note always starts with one section ("Section 1"), holding `doc` when one is given. */
  async create(userId: string, input: NewNote): Promise<NoteDetail> {
    await this.checkNode(input.syllabusNodeId);
    const notebookId = input.notebookId ? (await this.books.get(userId, input.notebookId)).id : await this.books.unfiledId(userId);
    const doc = input.doc ?? emptyDoc();
    if (excerptIds(doc).length) throw new AppError(400, 'validation_failed', 'doc: saved excerpts can only be added from a source');
    const id = newId();
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t.insert(userNotes).values({
        id,
        userId,
        notebookId,
        title: input.title?.trim() || 'Untitled note',
        syllabusNodeId: input.syllabusNodeId ?? null,
        tags: dedupe(input.tags ?? []),
      });
      await t.insert(noteSections).values({
        id: newId(),
        noteId: id,
        title: 'Section 1',
        position: 0,
        bodyDoc: doc,
        bodyText: docToText(doc),
      });
      await refreshNoteCache(t, id);
      await reindexNote(t, id);
    });
    return this.get(userId, id);
  }

  async get(userId: string, id: string): Promise<NoteDetail> {
    const r = await this.loadRow(userId, id);
    return this.detail(r, r.notebookName);
  }

  async list(userId: string, q: ListQuery): Promise<{ notes: NoteCard[]; nextOffset: number | null }> {
    if (q.deleted) await purgeExpired(this.db, userId);
    const where: SQL[] = [eq(userNotes.userId, userId), q.deleted ? isNotNull(userNotes.deletedAt) : isNull(userNotes.deletedAt)];
    if (q.notebook) where.push(eq(userNotes.notebookId, q.notebook));
    if (q.subject) {
      where.push(
        sql`(${userNotes.syllabusNodeId} = ${q.subject} or exists (select 1 from notes.search_units u where u.note_id = ${userNotes.id} and u.subject_node_id = ${q.subject}))`,
      );
    }
    if (q.topic) {
      where.push(
        sql`(${userNotes.syllabusNodeId} = ${q.topic} or exists (select 1 from notes.search_units u where u.note_id = ${userNotes.id} and u.topic_node_id = ${q.topic}))`,
      );
    }
    if (q.tag) where.push(sql`${q.tag} = any(${userNotes.tags})`);
    if (q.hasSources) where.push(sql`${userNotes.sourceCount} > 0`);
    const wq = q.q?.trim() ? parseWordQuery(q.q) : null;
    if (wq) where.push(sql`exists (select 1 from notes.search_units u where u.note_id = ${userNotes.id} and ${unitMatches(sql`u.text`, wq)})`);
    const order =
      q.sort === 'title'
        ? [asc(sql`lower(${userNotes.title})`), asc(userNotes.id)]
        : q.sort === 'created'
          ? [desc(userNotes.createdAt), desc(userNotes.id)]
          : q.deleted
            ? [desc(userNotes.deletedAt), desc(userNotes.id)]
            : [desc(userNotes.pinned), desc(userNotes.updatedAt), desc(userNotes.id)];
    const offset = q.offset ?? 0;
    const rows = await this.db
      .select({ n: userNotes, notebookName: notebooks.name })
      .from(userNotes)
      .innerJoin(notebooks, eq(notebooks.id, userNotes.notebookId))
      .where(and(...where))
      .orderBy(...order)
      .limit(q.limit + 1)
      .offset(offset);
    const page = rows.slice(0, q.limit);
    const topics = await resolveTopics(
      this.db,
      page.map((r) => r.n.syllabusNodeId),
    );
    return {
      notes: page.map((r) => ({
        ...this.card(r.n, r.notebookName, topics),
        snippet: r.n.preview,
      })),
      nextOffset: rows.length > q.limit ? offset + q.limit : null,
    };
  }

  /** Syllabus topics a note or section can be filed under, with their unit and subject. `subject` is a subject's syllabus node id. */
  async topics(
    q?: string,
    subject?: string,
  ): Promise<{ id: string; title: string; unit: { id: string; title: string } | null; subject: { id: string; title: string } | null }[]> {
    const where: SQL[] = [eq(syllabusNodes.level, 5), inArray(syllabusNodes.status, ['published', 'sample'])];
    const text = q?.trim();
    if (text) where.push(sql`${syllabusNodes.title} ilike ${`%${text.replace(/[%_\\]/g, '\\$&')}%`}`);
    if (subject) {
      const [s] = await this.db.select({ path: syllabusNodes.path }).from(syllabusNodes).where(eq(syllabusNodes.id, subject));
      if (!s) return [];
      where.push(sql`${syllabusNodes.path} like ${`${s.path}/%`}`);
    }
    const nodes = await this.db
      .select()
      .from(syllabusNodes)
      .where(and(...where))
      .orderBy(asc(syllabusNodes.path), asc(syllabusNodes.order))
      .limit(60);
    const parents = await this.db
      .select({ id: syllabusNodes.id, title: syllabusNodes.title })
      .from(syllabusNodes)
      .where(
        inArray(
          syllabusNodes.id,
          nodes.map((n) => n.parentId).filter((x): x is string => !!x),
        ),
      );
    const subjects = await subjectsOfNodes(
      this.db,
      nodes.map((n) => n.id),
    );
    return nodes.map((n) => {
      const s = subjects.get(n.id);
      return { id: n.id, title: n.title, unit: parents.find((p) => p.id === n.parentId) ?? null, subject: s ? { id: s.syllabusNodeId, title: s.title } : null };
    });
  }

  /** Changes the note's own details. Section text is edited through the section routes. */
  async update(userId: string, id: string, patch: NotePatch): Promise<NoteDetail> {
    const current = await this.loadRow(userId, id);
    if (current.deletedAt) throw new AppError(404, 'not_found', 'Note not found');
    if (patch.version !== current.version) throw await this.conflict(current);
    await this.checkNode(patch.syllabusNodeId);
    const set: Partial<typeof userNotes.$inferInsert> = {};
    if (patch.title !== undefined && patch.title.trim() !== current.title) set.title = patch.title.trim();
    if (patch.tags !== undefined) {
      const tags = dedupe(patch.tags);
      if (tags.join('\u0000') !== current.tags.join('\u0000')) set.tags = tags;
    }
    if (patch.notebookId !== undefined && patch.notebookId !== current.notebookId) set.notebookId = (await this.books.get(userId, patch.notebookId)).id;
    if (patch.syllabusNodeId !== undefined && patch.syllabusNodeId !== current.syllabusNodeId) set.syllabusNodeId = patch.syllabusNodeId;
    if (patch.pinned !== undefined && patch.pinned !== current.pinned) set.pinned = patch.pinned;
    if (!Object.keys(set).length) return this.get(userId, id);
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const updated = await t
        .update(userNotes)
        .set({ ...set, version: current.version + 1, updatedAt: new Date() })
        .where(and(owned(userId, id), eq(userNotes.version, current.version), isNull(userNotes.deletedAt)))
        .returning({ id: userNotes.id });
      if (!updated.length) throw await this.conflict(await this.loadRow(userId, id, t));
      if (set.syllabusNodeId !== undefined) await reindexNote(t, id);
      else if (set.title !== undefined) await reindexNoteTitle(t, id);
    });
    return this.get(userId, id);
  }

  private async conflict(current: Row & { notebookName: string }): Promise<AppError> {
    return new AppError(409, 'version_conflict', 'This note changed elsewhere', { current: await this.detail(current, current.notebookName) });
  }

  async remove(userId: string, id: string): Promise<void> {
    const rows = await this.db
      .update(userNotes)
      .set({ deletedAt: new Date() })
      .where(and(owned(userId, id), isNull(userNotes.deletedAt)))
      .returning({ id: userNotes.id });
    if (!rows.length) throw new AppError(404, 'not_found', 'Note not found');
  }

  async restore(userId: string, id: string): Promise<NoteDetail> {
    const rows = await this.db
      .update(userNotes)
      .set({ deletedAt: null, updatedAt: new Date() })
      .where(and(owned(userId, id), isNotNull(userNotes.deletedAt)))
      .returning({ id: userNotes.id });
    if (!rows.length) throw new AppError(404, 'not_found', 'Note not found');
    return this.get(userId, id);
  }

  async removePermanently(userId: string, id: string): Promise<void> {
    const r = await this.loadRow(userId, id);
    if (!r.deletedAt) throw new AppError(409, 'conflict', 'Move the note to trash first');
    await this.db.delete(userNotes).where(owned(userId, id));
  }

  /** Copies the note with all its live sections and saved excerpts (new ids, same provenance). */
  async duplicate(userId: string, id: string): Promise<NoteDetail> {
    const r = await this.loadRow(userId, id);
    if (r.deletedAt) throw new AppError(404, 'not_found', 'Note not found');
    const copyId = newId();
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t.insert(userNotes).values({
        id: copyId,
        userId,
        notebookId: r.notebookId,
        title: `Copy of ${r.title}`.slice(0, 200),
        syllabusNodeId: r.syllabusNodeId,
        tags: r.tags,
      });
      const sections = await t
        .select()
        .from(noteSections)
        .where(and(eq(noteSections.noteId, id), isNull(noteSections.deletedAt)))
        .orderBy(asc(noteSections.position));
      for (const s of sections) {
        const sectionId = newId();
        const sources = await t.select().from(noteSources).where(eq(noteSources.sectionId, s.id));
        const map = new Map(sources.map((x) => [x.id, newId()]));
        await t.insert(noteSections).values({
          id: sectionId,
          noteId: copyId,
          title: s.title,
          position: s.position,
          bodyDoc: remapExcerpts(s.bodyDoc, map),
          bodyText: s.bodyText,
          syllabusNodeId: s.syllabusNodeId,
        });
        if (sources.length)
          await t.insert(noteSources).values(
            sources.map((x) => ({
              ...x,
              id: map.get(x.id) as string,
              noteId: copyId,
              sectionId,
              capturedAt: new Date(),
            })),
          );
      }
      await refreshNoteCache(t, copyId);
      await reindexNote(t, copyId);
    });
    return this.get(userId, copyId);
  }

  /** All-or-nothing: every id must belong to the caller or nothing changes. */
  async bulk(userId: string, ids: string[], action: { type: 'move'; notebookId: string } | { type: 'tag'; tag: string } | { type: 'delete' }): Promise<number> {
    const unique = [...new Set(ids)];
    // Looked up before the transaction: a second query on the pool inside it would wait on the held connection.
    const target = action.type === 'move' ? await this.books.get(userId, action.notebookId) : null;
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const found = await t
        .select({ id: userNotes.id, tags: userNotes.tags })
        .from(userNotes)
        .where(and(eq(userNotes.userId, userId), inArray(userNotes.id, unique), isNull(userNotes.deletedAt)));
      if (found.length !== unique.length) throw new AppError(404, 'not_found', 'Note not found');
      if (action.type === 'move') {
        await t
          .update(userNotes)
          .set({
            notebookId: (target as { id: string }).id,
            updatedAt: new Date(),
            version: sql`${userNotes.version} + 1`,
          })
          .where(inArray(userNotes.id, unique));
      } else if (action.type === 'tag') {
        const tag = action.tag;
        for (const n of found) {
          if (!n.tags.includes(tag) && n.tags.length >= MAX_TAGS) throw new AppError(400, 'validation_failed', 'tag: a note can have at most 10 tags');
        }
        await t
          .update(userNotes)
          .set({
            tags: sql`case when ${tag} = any(${userNotes.tags}) then ${userNotes.tags} else array_append(${userNotes.tags}, ${tag}) end`,
            updatedAt: new Date(),
            version: sql`${userNotes.version} + 1`,
          })
          .where(inArray(userNotes.id, unique));
      } else {
        await t.update(userNotes).set({ deletedAt: new Date() }).where(inArray(userNotes.id, unique));
      }
      return unique.length;
    });
  }
}

function dedupe(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
}
