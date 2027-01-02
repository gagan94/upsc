import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { lessonProgress } from '../db/schema/learn';

export type LessonStatus = 'not_started' | 'in_progress' | 'completed';
export interface LessonState {
  status: LessonStatus;
  pct: number;
  lastSection: number;
}
export const NOT_STARTED: LessonState = { status: 'not_started', pct: 0, lastSection: 0 };

/** This student's state for each of the given lessons; lessons never opened are simply absent. */
export async function lessonStates(db: Db, userId: string, activityIds: string[]): Promise<Map<string, LessonState>> {
  if (activityIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), inArray(lessonProgress.activityId, activityIds)));
  return new Map(rows.map((r) => [r.activityId, { status: r.status, pct: r.progressPct, lastSection: r.lastSection }]));
}
