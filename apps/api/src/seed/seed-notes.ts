import { readFileSync } from 'fs';
import { join } from 'path';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { users } from '../db/schema';
import { notebooks, userNotes, type NoteDoc, type NoteNode } from '../db/schema/notes';
import { docToText } from '../notes/doc';
import { NotebooksService } from '../notes/notebooks.service';
import { seedId } from './ids';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

type Block = { h: string } | { p: string } | { hl: string } | { ul: string[] } | { ol: string[] };
export interface NoteSeed {
  slug: string;
  title: string;
  notebook: string;
  tags: string[];
  updatedDaysAgo: number;
  trashedDaysAgo?: number;
  blocks: Block[];
}

const DAY = 86_400_000;
export const loadNotes = (): NoteSeed[] => JSON.parse(readFileSync(join(__dirname, '../../seed-data/notes-samples.json'), 'utf8'));
export const noteSeedId = (slug: string): string => seedId(`note:${slug}`);
export const noteIds = (): string[] => loadNotes().map((n) => noteSeedId(n.slug));

const text = (t: string, marks?: NoteNode['marks']): NoteNode => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const para = (t: string, marks?: NoteNode['marks']): NoteNode => ({ type: 'paragraph', content: [text(t, marks)] });
const list = (type: 'bulletList' | 'orderedList', items: string[]): NoteNode => ({
  type,
  content: items.map((i) => ({ type: 'listItem', content: [para(i)] })),
});

/** Compact seed blocks to a Tiptap-compatible doc. */
export function toDoc(blocks: Block[]): NoteDoc {
  const content = blocks.map((b): NoteNode => {
    if ('h' in b) return { type: 'heading', attrs: { level: 2 }, content: [text(b.h)] };
    if ('p' in b) return para(b.p);
    if ('hl' in b) return para(b.hl, [{ type: 'highlight' }]);
    if ('ul' in b) return list('bulletList', b.ul);
    return list('orderedList', b.ol);
  });
  return { type: 'doc', content };
}

/**
 * Sample notes for the demo student only. Re-seeding resets these rows but never overwrites a note
 * the student has edited (version > 1).
 */
export async function seedNotes(db: Db, ctx: SeedContext): Promise<void> {
  const now = ctx.now ?? new Date();
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return;
  await new NotebooksService(db).ensureDefaults(student.id);
  const books = await db.select({ id: notebooks.id, name: notebooks.name }).from(notebooks).where(eq(notebooks.userId, student.id));
  const byName = new Map(books.map((b) => [b.name, b.id]));
  for (const n of loadNotes()) {
    const notebookId = byName.get(n.notebook);
    if (!notebookId) throw new Error(`seed notes: unknown notebook "${n.notebook}"`);
    const doc = toDoc(n.blocks);
    const updatedAt = new Date(now.getTime() - n.updatedDaysAgo * DAY);
    const values = {
      userId: student.id,
      notebookId,
      title: n.title,
      bodyDoc: doc,
      bodyText: docToText(doc),
      tags: n.tags,
      version: 1,
      createdAt: updatedAt,
      updatedAt,
      deletedAt: n.trashedDaysAgo ? new Date(now.getTime() - n.trashedDaysAgo * DAY) : null,
    };
    await db
      .insert(userNotes)
      .values({ id: noteSeedId(n.slug), ...values })
      .onConflictDoUpdate({ target: userNotes.id, set: values, setWhere: eq(userNotes.version, 1) });
  }
}

/** Notebook ids that belong to the demo student (for the SeedReport). */
export async function studentNotebookCount(db: Db): Promise<number> {
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return 0;
  const rows = await db.select({ id: notebooks.id }).from(notebooks).where(eq(notebooks.userId, student.id));
  return rows.length;
}
