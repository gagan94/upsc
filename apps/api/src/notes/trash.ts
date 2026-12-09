import { and, eq, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { userNotes } from '../db/schema/notes';

export const TRASH_DAYS = 30;

/** Permanently removes a user's notes deleted more than 30 days before `now`. Returns how many. */
export async function purgeExpired(db: Db, userId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000);
  const rows = await db
    .delete(userNotes)
    .where(and(eq(userNotes.userId, userId), isNotNull(userNotes.deletedAt), lt(userNotes.deletedAt, cutoff)))
    .returning({ id: userNotes.id });
  return rows.length;
}

/** Same purge for every user (used by the CLI). */
export async function purgeAllExpired(db: Db, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000);
  const rows = await db
    .delete(userNotes)
    .where(and(isNotNull(userNotes.deletedAt), lt(userNotes.deletedAt, cutoff)))
    .returning({ id: userNotes.id });
  return rows.length;
}
