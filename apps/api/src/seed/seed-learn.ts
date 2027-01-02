import { eq } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { users } from '../db/schema';
import { lessonProgress } from '../db/schema/learn';
import { activityId, loadLessons } from './seed-catalog';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

/** The first three Indian Polity sample lessons: two finished, the third part-read. */
const samples = () =>
  loadLessons()
    .filter((l) => l.subject === 'indian-polity')
    .sort((a, b) => a.module - b.module || a.activity - b.activity)
    .slice(0, 3)
    .map((l) => activityId(l.subject, l.module, l.activity));

export const seededProgressIds = samples;

/** Sample progress for the demo student. Rows the student already has are never changed. */
export async function seedLearn(db: Db, ctx: SeedContext): Promise<void> {
  const now = ctx.now ?? new Date();
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return;
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  for (const [i, activity] of samples().entries()) {
    const done = i < 2;
    await db
      .insert(lessonProgress)
      .values({
        userId: student.id,
        activityId: activity,
        status: done ? 'completed' : 'in_progress',
        sectionsSeen: [0],
        progressPct: done ? 100 : 40,
        lastSection: 0,
        startedAt: ago(3 - i),
        completedAt: done ? ago(3 - i) : null,
        updatedAt: ago(2 - i),
      })
      .onConflictDoNothing();
  }
}
