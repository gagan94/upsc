import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { subjectsOfNodes } from '../catalog/syllabus';
import type { Db } from '../db/db.module';
import { syllabusNodes } from '../db/schema';
import { noteSections, noteSources, type NoteDoc, type SourceAnchor } from '../db/schema/notes';

export interface NodeRef {
  id: string;
  title: string;
}
/** A syllabus topic with its subject. `subject.id` is the subject's syllabus node id. */
export interface TopicRef extends NodeRef {
  subject: NodeRef | null;
}

export interface SourceView {
  id: string;
  sectionId: string;
  sourceType: 'lesson';
  sourceId: string;
  quote: string;
  anchor: SourceAnchor;
  status: 'ok' | 'changed' | 'unavailable';
  lessonTitle: string;
  moduleTitle: string | null;
  subject: NodeRef | null;
  topic: NodeRef | null;
  lessonSection: { index: number | null; heading: string | null };
  capturedAt: string;
}

export interface SectionView {
  id: string;
  noteId: string;
  title: string;
  position: number;
  doc: NoteDoc;
  version: number;
  syllabusNodeId: string | null;
  topic: TopicRef | null;
  updatedAt: string;
  excerpts: SourceView[];
}

export function sourceView(s: typeof noteSources.$inferSelect): SourceView {
  return {
    id: s.id,
    sectionId: s.sectionId,
    sourceType: s.sourceType,
    sourceId: s.sourceId,
    quote: s.quote,
    anchor: s.anchor,
    status: s.status,
    lessonTitle: s.lessonTitle,
    moduleTitle: s.moduleTitle,
    subject: s.subjectNodeId ? { id: s.subjectNodeId, title: s.subjectTitle ?? '' } : null,
    topic: s.topicNodeId ? { id: s.topicNodeId, title: s.topicTitle ?? '' } : null,
    lessonSection: {
      index: s.lessonSectionIndex,
      heading: s.lessonSectionHeading,
    },
    capturedAt: s.capturedAt.toISOString(),
  };
}

/** Titles and subjects for a set of syllabus node ids (unknown ids are absent from the result). */
export async function resolveTopics(ex: Db, nodeIds: (string | null | undefined)[]): Promise<Map<string, TopicRef>> {
  const ids = [...new Set(nodeIds.filter((x): x is string => !!x))];
  const out = new Map<string, TopicRef>();
  if (!ids.length) return out;
  const nodes = await ex.select({ id: syllabusNodes.id, title: syllabusNodes.title }).from(syllabusNodes).where(inArray(syllabusNodes.id, ids));
  const subjects = await subjectsOfNodes(ex, ids);
  for (const n of nodes) {
    const s = subjects.get(n.id);
    out.set(n.id, {
      id: n.id,
      title: n.title,
      subject: s ? { id: s.syllabusNodeId, title: s.title } : null,
    });
  }
  return out;
}

/** Live sections of a note (or just the given ones) in order, with their saved excerpts. */
export async function loadSectionViews(ex: Db, noteId: string, only?: string[]): Promise<SectionView[]> {
  const where = [eq(noteSections.noteId, noteId), isNull(noteSections.deletedAt)];
  if (only) where.push(inArray(noteSections.id, only));
  const sections = await ex
    .select()
    .from(noteSections)
    .where(and(...where))
    .orderBy(asc(noteSections.position), asc(noteSections.createdAt));
  if (!sections.length) return [];
  const sources = await ex
    .select()
    .from(noteSources)
    .where(
      and(
        eq(noteSources.noteId, noteId),
        inArray(
          noteSources.sectionId,
          sections.map((s) => s.id),
        ),
      ),
    )
    .orderBy(asc(noteSources.capturedAt));
  const topics = await resolveTopics(
    ex,
    sections.map((s) => s.syllabusNodeId),
  );
  return sections.map((s) => ({
    id: s.id,
    noteId: s.noteId,
    title: s.title,
    position: s.position,
    doc: s.bodyDoc,
    version: s.version,
    syllabusNodeId: s.syllabusNodeId,
    topic: s.syllabusNodeId ? (topics.get(s.syllabusNodeId) ?? null) : null,
    updatedAt: s.updatedAt.toISOString(),
    excerpts: sources.filter((x) => x.sectionId === s.id).map(sourceView),
  }));
}
