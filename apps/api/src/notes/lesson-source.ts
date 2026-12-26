import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { blockText, lessonSections } from '../catalog/lesson-text';
import type { Db } from '../db/db.module';
import { activities, lessons, modules, subjects, syllabusNodes } from '../db/schema/catalog';

export const MAX_QUOTE_WORDS = 1000;

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export const countWords = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

export interface LessonForSource {
  id: string;
  title: string;
  module: { id: string; title: string };
  subject: { id: string; slug: string; title: string; syllabusNodeId: string; entitlementKey: string | null };
  topic: { id: string; title: string } | null;
  blocks: unknown[];
}

/** A published lesson in a published subject, or null (missing, draft or unpublished all look the same to a caller). */
export async function loadLessonForSource(ex: Db, activityId: string): Promise<LessonForSource | null> {
  const [r] = await ex
    .select({
      id: activities.id,
      title: activities.title,
      moduleId: modules.id,
      moduleTitle: modules.title,
      subjectId: subjects.id,
      subjectSlug: subjects.slug,
      subjectTitle: subjects.title,
      subjectNode: subjects.syllabusNodeId,
      entitlementKey: subjects.entitlementKey,
      topicId: activities.syllabusNodeId,
      body: lessons.bodyBlocks,
    })
    .from(activities)
    .innerJoin(lessons, eq(lessons.activityId, activities.id))
    .innerJoin(modules, eq(modules.id, activities.moduleId))
    .innerJoin(subjects, eq(subjects.id, modules.subjectId))
    .where(and(eq(activities.id, activityId), eq(activities.type, 'lesson'), eq(activities.status, 'published'), eq(subjects.status, 'published')));
  if (!r) return null;
  let topic: LessonForSource['topic'] = null;
  if (r.topicId) {
    const [t] = await ex.select({ id: syllabusNodes.id, title: syllabusNodes.title }).from(syllabusNodes).where(eq(syllabusNodes.id, r.topicId));
    topic = t ?? null;
  }
  return {
    id: r.id,
    title: r.title,
    module: { id: r.moduleId, title: r.moduleTitle },
    subject: { id: r.subjectId, slug: r.subjectSlug, title: r.subjectTitle, syllabusNodeId: r.subjectNode, entitlementKey: r.entitlementKey },
    topic,
    blocks: Array.isArray(r.body) ? r.body : [],
  };
}

/** The lesson block a source points at: `blockId` is the block's index in the lesson body, as a string. */
export function blockAt(lesson: LessonForSource, blockId: string): { index: number; text: string } | null {
  if (!/^\d{1,5}$/.test(blockId)) return null;
  const index = Number(blockId);
  if (index >= lesson.blocks.length) return null;
  return { index, text: blockText(lesson.blocks[index]) };
}

/** Which lesson section (heading and number) a block belongs to. */
export function sectionOfBlock(lesson: LessonForSource, blockIndex: number): { index: number; heading: string | null } | null {
  const s = lessonSections(lesson.blocks).find((x) => x.blocks.some((b) => b.blockIndex === blockIndex));
  return s ? { index: s.index, heading: s.heading } : null;
}

/** Finds `quote` in `text`: at the stated offsets, else when it occurs exactly once. Returns the offsets to store, or null. */
export function locateQuote(text: string, quote: string, start: number, end: number): { start: number; end: number } | null {
  if (text.slice(start, end) === quote) return { start, end };
  const first = text.indexOf(quote);
  if (first < 0 || text.indexOf(quote, first + 1) >= 0) return null;
  return { start: first, end: first + quote.length };
}

/** Where a passage came from, frozen at save time (subject, topic, lesson, module and lesson section). */
export function sourceSnapshot(lesson: LessonForSource, blockIndex: number) {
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
