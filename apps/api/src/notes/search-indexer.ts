import { and, eq, isNull } from 'drizzle-orm';
import { subjectsOfNodes } from '../catalog/syllabus';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { noteSections, noteSources, searchUnits, userNotes } from '../db/schema/notes';
import { chunkText } from './units';

type UnitRow = typeof searchUnits.$inferInsert;

/** Section names the app generates itself; indexing them would make every note match "section" or "notes". */
const GENERATED_TITLE = /^(section \d+|notes)$/i;

/**
 * Rebuilds the search pieces of one section (its title, its own text, and each saved excerpt).
 * Call it inside the same transaction as the write so the index never drifts from the text.
 * A soft-deleted section keeps no pieces.
 */
export async function reindexSection(ex: Db, sectionId: string): Promise<void> {
  await ex.delete(searchUnits).where(eq(searchUnits.sectionId, sectionId));
  const [row] = await ex
    .select({
      s: noteSections,
      noteId: userNotes.id,
      userId: userNotes.userId,
      noteTopic: userNotes.syllabusNodeId,
    })
    .from(noteSections)
    .innerJoin(userNotes, eq(userNotes.id, noteSections.noteId))
    .where(eq(noteSections.id, sectionId));
  if (!row || row.s.deletedAt) return;
  const sources = await ex.select().from(noteSources).where(eq(noteSources.sectionId, sectionId));
  const topic = row.s.syllabusNodeId ?? row.noteTopic;
  const subjects = await subjectsOfNodes(ex, topic ? [topic] : []);
  const subjectNodeId = topic ? (subjects.get(topic)?.syllabusNodeId ?? null) : null;
  const base = {
    userId: row.userId,
    noteId: row.noteId,
    sectionId,
    sourceId: null,
    subjectNodeId,
    topicNodeId: topic ?? null,
    lessonActivityId: null,
    lessonSectionHeading: null,
    lessonSectionIndex: null,
  };
  const rows: UnitRow[] = [];
  let position = 0;
  if (row.s.title.trim() && !GENERATED_TITLE.test(row.s.title.trim())) {
    rows.push({
      id: newId(),
      ...base,
      unitKind: 'section_title',
      text: row.s.title.trim(),
      position: position++,
    });
  }
  for (const text of chunkText(row.s.bodyText))
    rows.push({
      id: newId(),
      ...base,
      unitKind: 'section_text',
      text,
      position: position++,
    });
  for (const s of sources) {
    for (const text of chunkText(s.quote)) {
      rows.push({
        id: newId(),
        userId: row.userId,
        noteId: row.noteId,
        sectionId,
        sourceId: s.id,
        unitKind: 'excerpt',
        text,
        subjectNodeId: s.subjectNodeId,
        topicNodeId: s.topicNodeId,
        lessonActivityId: s.sourceId,
        lessonSectionHeading: s.lessonSectionHeading,
        lessonSectionIndex: s.lessonSectionIndex,
        position: position++,
      });
    }
  }
  if (rows.length) await ex.insert(searchUnits).values(rows);
}

/** Rebuilds the piece for a note's title (its topic decides the subject/topic shown with a title hit). */
export async function reindexNoteTitle(ex: Db, noteId: string): Promise<void> {
  await ex.delete(searchUnits).where(and(eq(searchUnits.noteId, noteId), eq(searchUnits.unitKind, 'note_title')));
  const [n] = await ex.select().from(userNotes).where(eq(userNotes.id, noteId));
  if (!n) return;
  const subjects = await subjectsOfNodes(ex, n.syllabusNodeId ? [n.syllabusNodeId] : []);
  await ex.insert(searchUnits).values({
    id: newId(),
    userId: n.userId,
    noteId,
    sectionId: null,
    sourceId: null,
    unitKind: 'note_title',
    text: n.title,
    subjectNodeId: n.syllabusNodeId ? (subjects.get(n.syllabusNodeId)?.syllabusNodeId ?? null) : null,
    topicNodeId: n.syllabusNodeId,
    lessonActivityId: null,
    lessonSectionHeading: null,
    lessonSectionIndex: null,
    position: 0,
  });
}

/** Rebuilds everything for a note: its title and every live section. */
export async function reindexNote(ex: Db, noteId: string): Promise<void> {
  await reindexNoteTitle(ex, noteId);
  const sections = await ex
    .select({ id: noteSections.id })
    .from(noteSections)
    .where(and(eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)));
  for (const s of sections) await reindexSection(ex, s.id);
}

/** Rebuilds the index for every note (repair tool and post-migration step). Returns the number of notes. */
export async function reindexAll(ex: Db): Promise<number> {
  const all = await ex.select({ id: userNotes.id }).from(userNotes);
  for (const n of all) await reindexNote(ex, n.id);
  return all.length;
}
