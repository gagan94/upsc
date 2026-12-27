import { and, eq, isNull } from 'drizzle-orm';
import { newId } from '../db/ids';
import type { Db } from '../db/db.module';
import { mistakeEntries, questions, users } from '../db/schema';
import { cardSchedule, cards } from '../db/schema/revision';
import { questionCardText } from './question-card';
import { sha256 } from './suggester';
import { START_EASE } from './scheduler';
import { startOfLocalDay } from './time';

export const mistakeKey = (questionId: string) => `mistake:${questionId}`;

/**
 * Makes sure a wrong or guessed practice answer has a mistake card (1, 3 and 7 days, see the scheduler).
 * A new mistake creates the card due tomorrow. A fresh wrong answer on an existing card sends it back to the bottom of the ladder.
 * A guess that turned out right never disturbs a card that already exists. Runs inside the caller's transaction.
 */
export async function recordMistakeCard(ex: Db, userId: string, questionId: string, reason: 'incorrect' | 'guessed', now = new Date()): Promise<void> {
  const [q] = await ex.select().from(questions).where(eq(questions.id, questionId));
  if (!q) return;
  const [u] = await ex.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  const tz = u?.tz ?? 'Asia/Kolkata';
  const tomorrow = startOfLocalDay(now, tz, 1);
  const key = mistakeKey(questionId);
  const [have] = await ex
    .select({ id: cards.id, state: cards.state })
    .from(cards)
    .where(and(eq(cards.userId, userId), eq(cards.sourceKey, key), isNull(cards.deletedAt)));
  if (have) {
    if (reason !== 'incorrect') return;
    const [s] = await ex.select().from(cardSchedule).where(eq(cardSchedule.cardId, have.id));
    await ex
      .update(cardSchedule)
      .set({ dueAt: tomorrow, intervalDays: 0, reps: 0, lapses: (s?.lapses ?? 0) + 1 })
      .where(eq(cardSchedule.cardId, have.id));
    // A suspended or archived card is the student's choice: leave it out of the queue.
    if (have.state !== 'suspended' && have.state !== 'archived') await ex.update(cards).set({ state: 'new', updatedAt: now }).where(eq(cards.id, have.id));
    return;
  }
  const text = questionCardText(q);
  const id = newId();
  await ex.insert(cards).values({
    id,
    userId,
    type: 'mistake',
    front: text.front,
    back: text.back,
    sourceType: 'mistake',
    sourceRef: { id: q.id, parentId: q.id },
    sourceKey: key,
    sourceSnapshot: { text: q.stem, label: q.topic ?? '', textHash: sha256(q.stem) },
    subjectNodeId: q.subjectNodeId,
    createdBy: 'rule',
    state: 'new',
  });
  await ex.insert(cardSchedule).values({ cardId: id, userId, dueAt: tomorrow, ease: START_EASE });
}

/** Creates the missing mistake cards for everything in the student's unresolved mistake notebook. Existing cards are left alone. */
export async function syncMistakeCards(ex: Db, userId: string, now = new Date()): Promise<{ created: number; total: number }> {
  const entries = await ex
    .select({ questionId: mistakeEntries.questionId, reason: mistakeEntries.reason })
    .from(mistakeEntries)
    .where(and(eq(mistakeEntries.userId, userId), isNull(mistakeEntries.resolvedAt)));
  const have = new Set(
    (
      await ex
        .select({ key: cards.sourceKey })
        .from(cards)
        .where(and(eq(cards.userId, userId), isNull(cards.deletedAt)))
    )
      .map((r) => r.key)
      .filter((k): k is string => !!k),
  );
  let created = 0;
  for (const e of entries) {
    if (have.has(mistakeKey(e.questionId))) continue;
    await recordMistakeCard(ex, userId, e.questionId, 'guessed', now);
    created += 1;
  }
  return { created, total: entries.length };
}
