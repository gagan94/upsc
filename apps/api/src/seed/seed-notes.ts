import { readFileSync } from 'fs';
import { join } from 'path';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { users } from '../db/schema';
import { activities, modules, subjects, syllabusNodes } from '../db/schema';
import { notebooks, noteSections, noteSources, userNotes, type NoteDoc, type NoteNode } from '../db/schema/notes';
import { appendNodes, docToText, emptyDoc } from '../notes/doc';
import { blockAt, loadLessonForSource, sha256, sourceSnapshot } from '../notes/lesson-source';
import { NotebooksService } from '../notes/notebooks.service';
import { refreshNoteCache } from '../notes/note-cache';
import { reindexNote, reindexSection } from '../notes/search-indexer';
import { activityId } from './seed-catalog';
import { seedId } from './ids';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

type Block = { h: string } | { p: string } | { hl: string } | { ul: string[] } | { ol: string[] };
/** A lesson activity, named the way lessons.json names it. */
interface LessonRef {
  subject: string;
  module: number;
  activity: number;
}
/** A passage saved from a lesson. The quote is looked up in the lesson block at seed time, so no offsets are stored here. */
interface ExcerptSeed {
  lesson: LessonRef;
  block: number;
  quote: string;
  comment?: string;
}
interface SectionSeed {
  title: string;
  /** The lesson whose topic this section is about. */
  topic?: LessonRef;
  blocks: Block[];
  excerpts?: ExcerptSeed[];
}
export interface NoteSeed {
  slug: string;
  title: string;
  notebook: string;
  tags: string[];
  updatedDaysAgo: number;
  trashedDaysAgo?: number;
  /** Section 1. */
  blocks: Block[];
  /** Further sections, some with saved lesson passages. */
  extraSections?: SectionSeed[];
}

const DAY = 86_400_000;
const readSeed = <T>(file: string): T => JSON.parse(readFileSync(join(__dirname, '../../seed-data', file), 'utf8'));
/** Sample notes: `notes-samples.json` (section 1 of each) plus `notes-samples-sections.json` (more sections and saved lesson passages, by slug). */
export const loadNotes = (): NoteSeed[] => {
  const more = readSeed<Record<string, SectionSeed[]>>('notes-samples-sections.json');
  return readSeed<NoteSeed[]>('notes-samples.json').map((n) => (more[n.slug] ? { ...n, extraSections: more[n.slug] } : n));
};
export const noteSeedId = (slug: string): string => seedId(`note:${slug}`);
export const noteSectionSeedId = (slug: string, index = 0): string => seedId(`note-section:${slug}:${index}`);
export const noteSourceSeedId = (slug: string, section: number, i: number): string => seedId(`note-source:${slug}:${section}:${i}`);
const lessonId = (r: LessonRef): string => activityId(r.subject, r.module, r.activity);

async function topicNodeOf(db: Db, r: LessonRef): Promise<string | null> {
  const [row] = await db
    .select({ id: activities.syllabusNodeId })
    .from(activities)
    .where(eq(activities.id, lessonId(r)));
  return row?.id ?? null;
}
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
    const section = {
      noteId: noteSeedId(n.slug),
      title: 'Section 1',
      position: 0,
      bodyDoc: doc,
      bodyText: docToText(doc),
      version: 1,
      createdAt: updatedAt,
      updatedAt,
    };
    await db
      .insert(noteSections)
      .values({ id: noteSectionSeedId(n.slug), ...section })
      .onConflictDoUpdate({ target: noteSections.id, set: section, setWhere: eq(noteSections.version, 1) });
    await seedExtraSections(db, student.id, n, updatedAt);
    await refreshNoteCache(db, noteSeedId(n.slug));
    await reindexNote(db, noteSeedId(n.slug));
  }
}

/**
 * Sections 2..n of a sample note, with saved lesson passages (provenance read from the real lesson). Like the rest of the
 * seed, a section the student has edited (version > 1) is left alone; its saved passages are only ever added, never changed.
 */
async function seedExtraSections(db: Db, userId: string, n: NoteSeed, at: Date): Promise<void> {
  const noteId = noteSeedId(n.slug);
  for (const [k, s] of (n.extraSections ?? []).entries()) {
    const index = k + 1;
    const sectionId = noteSectionSeedId(n.slug, index);
    const topic = s.topic ? await topicNodeOf(db, s.topic) : null;
    const base = toDoc(s.blocks);
    let doc = s.blocks.length ? base : emptyDoc();
    const sources: (typeof noteSources.$inferInsert)[] = [];
    for (const [i, e] of (s.excerpts ?? []).entries()) {
      const lesson = await loadLessonForSource(db, lessonId(e.lesson));
      if (!lesson) throw new Error(`seed notes: lesson ${e.lesson.subject}/${e.lesson.module}/${e.lesson.activity} not found (seed the catalog first)`);
      const block = blockAt(lesson, String(e.block));
      const start = block ? block.text.indexOf(e.quote) : -1;
      if (!block || start < 0) throw new Error(`seed notes: "${e.quote}" is not in block ${e.block} of ${lesson.title}`);
      const id = noteSourceSeedId(n.slug, index, i);
      sources.push({
        id,
        userId,
        noteId,
        sectionId,
        sourceType: 'lesson',
        sourceId: lesson.id,
        anchor: { blockId: String(e.block), start, end: start + e.quote.length },
        quote: e.quote,
        quoteHash: sha256(e.quote),
        sourceTextHash: sha256(block.text),
        ...sourceSnapshot(lesson, block.index),
      });
      doc = appendNodes(doc, [
        { type: 'sourceExcerpt', attrs: { sourceId: id } },
        ...(e.comment ? [{ type: 'paragraph', content: [{ type: 'text', text: e.comment }] } as NoteNode] : []),
      ]);
    }
    const section = {
      noteId,
      title: s.title,
      position: index,
      bodyDoc: doc,
      bodyText: docToText(doc),
      syllabusNodeId: topic,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    await db
      .insert(noteSections)
      .values({ id: sectionId, ...section })
      .onConflictDoUpdate({ target: noteSections.id, set: section, setWhere: eq(noteSections.version, 1) });
    for (const src of sources) await db.insert(noteSources).values(src).onConflictDoNothing({ target: noteSources.id });
    await reindexSection(db, sectionId);
  }
}

/** Notebook ids that belong to the demo student (for the SeedReport). */
export async function studentNotebookCount(db: Db): Promise<number> {
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return 0;
  const rows = await db.select({ id: notebooks.id }).from(notebooks).where(eq(notebooks.userId, student.id));
  return rows.length;
}
