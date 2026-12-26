import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { activities, lessons, lessonSearchUnits } from '../db/schema/catalog';
import { lessonPieces } from './lesson-text';

/** Rebuilds the search pieces of one lesson: its summary, then every block with the section it belongs to. */
export async function reindexLesson(ex: Db, activityId: string): Promise<void> {
  await ex.delete(lessonSearchUnits).where(eq(lessonSearchUnits.activityId, activityId));
  const [l] = await ex.select({ summary: lessons.summary, bodyBlocks: lessons.bodyBlocks }).from(lessons).where(eq(lessons.activityId, activityId));
  if (!l) return;
  const rows: (typeof lessonSearchUnits.$inferInsert)[] = [];
  let position = 0;
  if (l.summary.trim())
    rows.push({ id: newId(), activityId, sectionIndex: null, sectionHeading: null, blockIndex: null, text: l.summary.trim(), position: position++ });
  for (const p of lessonPieces(l.bodyBlocks))
    rows.push({
      id: newId(),
      activityId,
      sectionIndex: p.sectionIndex,
      sectionHeading: p.sectionHeading,
      blockIndex: p.blockIndex,
      text: p.text,
      position: position++,
    });
  if (rows.length) await ex.insert(lessonSearchUnits).values(rows);
}

/** Rebuilds the pieces of every lesson (repair tool and post-migration step). Returns how many lessons. */
export async function reindexAllLessons(ex: Db): Promise<number> {
  const all = await ex
    .select({ id: activities.id })
    .from(activities)
    .where(and(eq(activities.type, 'lesson')));
  for (const a of all) await reindexLesson(ex, a.id);
  return all.length;
}
