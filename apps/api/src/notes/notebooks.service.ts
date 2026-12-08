import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { syllabusNodes } from '../db/schema';
import { notebooks, userNotes } from '../db/schema/notes';

export const UNFILED = 'Unfiled';
export const MAINS_ENRICHMENT = 'Mains enrichment';

export interface NotebookView {
  id: string;
  name: string;
  kind: 'subject' | 'custom' | 'system';
  syllabusNodeId: string | null;
  noteCount: number;
}

@Injectable()
export class NotebooksService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Idempotently creates the six subject notebooks and the two system ones for a user. */
  async ensureDefaults(userId: string, ex: Db = this.db): Promise<void> {
    const [parent] = await ex.select({ id: syllabusNodes.id }).from(syllabusNodes).where(eq(syllabusNodes.slug, 'prelims-gs-1'));
    const subjectNodes = parent
      ? await ex
          .select({ id: syllabusNodes.id, title: syllabusNodes.title })
          .from(syllabusNodes)
          .where(and(eq(syllabusNodes.parentId, parent.id), eq(syllabusNodes.level, 3)))
          .orderBy(asc(syllabusNodes.order))
      : [];
    const rows = [
      ...subjectNodes.map((n, i) => ({ name: n.title, kind: 'subject' as const, syllabusNodeId: n.id, position: i })),
      { name: MAINS_ENRICHMENT, kind: 'system' as const, syllabusNodeId: null, position: 100 },
      { name: UNFILED, kind: 'system' as const, syllabusNodeId: null, position: 101 },
    ];
    await ex
      .insert(notebooks)
      .values(rows.map((r) => ({ id: newId(), userId, ...r })))
      .onConflictDoNothing({ target: [notebooks.userId, notebooks.name] });
  }

  async list(userId: string): Promise<NotebookView[]> {
    await this.ensureDefaults(userId);
    const rows = await this.db
      .select({
        id: notebooks.id,
        name: notebooks.name,
        kind: notebooks.kind,
        syllabusNodeId: notebooks.syllabusNodeId,
        noteCount: count(userNotes.id),
      })
      .from(notebooks)
      .leftJoin(userNotes, and(eq(userNotes.notebookId, notebooks.id), isNull(userNotes.deletedAt)))
      .where(eq(notebooks.userId, userId))
      .groupBy(notebooks.id)
      .orderBy(asc(notebooks.position), asc(notebooks.createdAt));
    return rows;
  }

  async get(userId: string, id: string): Promise<typeof notebooks.$inferSelect> {
    const [row] = await this.db.select().from(notebooks).where(and(eq(notebooks.id, id), eq(notebooks.userId, userId)));
    if (!row) throw new AppError(404, 'not_found', 'Notebook not found');
    return row;
  }

  async unfiledId(userId: string, ex: Db = this.db): Promise<string> {
    await this.ensureDefaults(userId, ex);
    const [row] = await ex.select({ id: notebooks.id }).from(notebooks).where(and(eq(notebooks.userId, userId), eq(notebooks.name, UNFILED)));
    return row.id;
  }

  async create(userId: string, name: string): Promise<NotebookView> {
    await this.ensureDefaults(userId);
    const id = newId();
    const [{ max }] = await this.db
      .select({ max: sql<number>`coalesce(max(${notebooks.position}), 0)` })
      .from(notebooks)
      .where(and(eq(notebooks.userId, userId), eq(notebooks.kind, 'custom')));
    const inserted = await this.db
      .insert(notebooks)
      .values({ id, userId, name, kind: 'custom', position: 200 + Number(max) })
      .onConflictDoNothing({ target: [notebooks.userId, notebooks.name] })
      .returning({ id: notebooks.id });
    if (!inserted.length) throw new AppError(409, 'conflict', 'You already have a notebook with that name');
    return { id, name, kind: 'custom', syllabusNodeId: null, noteCount: 0 };
  }

  async rename(userId: string, id: string, name: string): Promise<NotebookView> {
    const nb = await this.get(userId, id);
    if (nb.kind !== 'custom') throw new AppError(409, 'conflict', 'Only your own notebooks can be renamed');
    const updated = await this.db
      .update(notebooks)
      .set({ name })
      .where(and(eq(notebooks.id, id), eq(notebooks.userId, userId), sql`not exists (select 1 from notes.notebooks o where o.user_id = ${userId} and o.name = ${name} and o.id <> ${id})`))
      .returning({ id: notebooks.id });
    if (!updated.length) throw new AppError(409, 'conflict', 'You already have a notebook with that name');
    const [view] = (await this.list(userId)).filter((n) => n.id === id);
    return view;
  }

  /** Deleting a custom notebook moves all its notes (including trashed ones) to Unfiled. */
  async remove(userId: string, id: string): Promise<void> {
    const nb = await this.get(userId, id);
    if (nb.kind !== 'custom') throw new AppError(409, 'conflict', 'Only your own notebooks can be deleted');
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const unfiled = await this.unfiledId(userId, t);
      await t.update(userNotes).set({ notebookId: unfiled }).where(and(eq(userNotes.notebookId, id), eq(userNotes.userId, userId)));
      await t.delete(notebooks).where(and(eq(notebooks.id, id), eq(notebooks.userId, userId)));
    });
  }
}
