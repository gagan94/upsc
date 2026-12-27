import { readFileSync } from 'fs';
import { join } from 'path';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { subjects, users } from '../db/schema';
import { cardSchedule, cards } from '../db/schema/revision';
import { startOfLocalDay } from '../revision/time';
import { seedId } from './ids';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

type Bucket = 'new' | 'today' | 'overdue' | 'learning' | 'upcoming' | 'mistake';
interface CardSeed {
  subject: string;
  type: 'qa' | 'cloze' | 'mistake';
  front: string;
  back: string;
  bucket: Bucket;
}

const TZ = 'Asia/Kolkata';
export const loadRevisionCards = (): CardSeed[] => JSON.parse(readFileSync(join(__dirname, '../../seed-data/revision-samples.json'), 'utf8'));
export const revisionCardId = (i: number): string => seedId(`revision-card:${i}`);
export const revisionCardIds = (): string[] => loadRevisionCards().map((_, i) => revisionCardId(i));

/** Where each kind of sample card sits in the schedule, so the student sees every state on day one. */
function placement(bucket: Bucket, i: number, now: Date) {
  const day = (n: number) => startOfLocalDay(now, TZ, n);
  switch (bucket) {
    case 'new':
      return { state: 'new' as const, dueAt: day(0), intervalDays: 0, reps: 0, ease: 2.5, lapses: 0, last: null };
    case 'today':
      return { state: 'review' as const, dueAt: day(0), intervalDays: 3, reps: 2, ease: 2.5, lapses: 0, last: day(-3) };
    case 'overdue':
      return { state: 'review' as const, dueAt: day(-(2 + (i % 3))), intervalDays: 6, reps: 3, ease: 2.36, lapses: 1, last: day(-8) };
    case 'learning':
      return {
        state: 'learning' as const,
        dueAt: new Date(now.getTime() - 5 * 60_000),
        intervalDays: 0,
        reps: 0,
        ease: 2.5,
        lapses: 0,
        last: new Date(now.getTime() - 15 * 60_000),
      };
    case 'upcoming':
      return { state: 'review' as const, dueAt: day(2 + (i % 9)), intervalDays: 8, reps: 3, ease: 2.6, lapses: 0, last: day(-6) };
    case 'mistake':
      return { state: 'review' as const, dueAt: day(0), intervalDays: 1, reps: 1, ease: 2.5, lapses: 0, last: day(-1) };
  }
}

/** About 30 sample cards for the demo student, labelled "Sample", spread over today, overdue, learning and upcoming. */
export async function seedRevision(db: Db, ctx: SeedContext): Promise<void> {
  const now = ctx.now ?? new Date();
  const [student] = await db.select({ id: users.id }).from(users).where(eq(users.email, STUDENT_EMAIL));
  if (!student) return;
  const nodes = new Map((await db.select({ slug: subjects.slug, node: subjects.syllabusNodeId }).from(subjects)).map((s) => [s.slug, s.node]));
  const list = loadRevisionCards();
  for (const [i, c] of list.entries()) {
    const node = nodes.get(c.subject);
    if (!node) throw new Error(`seed revision: unknown subject "${c.subject}"`);
    const id = revisionCardId(i);
    const p = placement(c.bucket, i, now);
    const [existing] = await db
      .select({ id: cards.id, state: cards.state })
      .from(cards)
      .where(and(eq(cards.id, id), eq(cards.userId, student.id)));
    // Re-running the seed keeps whatever the student has done to a sample card since.
    if (existing && existing.state !== p.state) continue;
    await db
      .insert(cards)
      .values({
        id,
        userId: student.id,
        type: c.type,
        front: c.front,
        back: c.back,
        subjectNodeId: node,
        tags: ['sample'],
        createdBy: 'rule',
        state: p.state,
        isSample: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    await db
      .insert(cardSchedule)
      .values({
        cardId: id,
        userId: student.id,
        dueAt: p.dueAt,
        intervalDays: p.intervalDays,
        ease: p.ease,
        reps: p.reps,
        lapses: p.lapses,
        lastReviewedAt: p.last,
      })
      .onConflictDoNothing();
  }
}
