import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { cardSchedule, cards, type CardSourceRef, type CardSourceSnapshot } from '../db/schema/revision';
import { subjectNodeAlias as subjectNode, topicNodeAlias as topicNode } from './aliases';
import { isDueToday, START_EASE } from './scheduler';
import { startOfLocalDay } from './time';

export type CardRow = typeof cards.$inferSelect;
export type ScheduleRow = typeof cardSchedule.$inferSelect;

export interface CardView {
  id: string;
  type: CardRow['type'];
  front: string;
  back: string;
  state: CardRow['state'];
  isSample: boolean;
  tags: string[];
  createdBy: CardRow['createdBy'];
  subject: { id: string; title: string } | null;
  topic: { id: string; title: string } | null;
  source: { type: NonNullable<CardRow['sourceType']>; ref: CardSourceRef; label: string; text: string } | null;
  dueAt: string | null;
  intervalDays: number;
  reps: number;
  lapses: number;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const MAX_SIDE = 2000;
export const MAX_CARDS = 5000;
export const notFound = () => new AppError(404, 'not_found', 'Card not found');

/** Columns a card view needs: the card, its schedule and the subject and topic titles. */
export const cardSelect = {
  card: cards,
  sched: cardSchedule,
  subjectTitle: subjectNode.title,
  topicTitle: topicNode.title,
};

export function toView(r: { card: CardRow; sched: ScheduleRow | null; subjectTitle: string | null; topicTitle: string | null }): CardView {
  const c = r.card;
  return {
    id: c.id,
    type: c.type,
    front: c.front,
    back: c.back,
    state: c.state,
    isSample: c.isSample,
    tags: c.tags,
    createdBy: c.createdBy,
    subject: c.subjectNodeId ? { id: c.subjectNodeId, title: r.subjectTitle ?? '' } : null,
    topic: c.topicNodeId ? { id: c.topicNodeId, title: r.topicTitle ?? '' } : null,
    source:
      c.sourceType && c.sourceRef && c.sourceSnapshot
        ? { type: c.sourceType, ref: c.sourceRef, label: c.sourceSnapshot.label, text: c.sourceSnapshot.text }
        : null,
    dueAt: r.sched && c.state !== 'suspended' && c.state !== 'archived' ? r.sched.dueAt.toISOString() : null,
    intervalDays: r.sched?.intervalDays ?? 0,
    reps: r.sched?.reps ?? 0,
    lapses: r.sched?.lapses ?? 0,
    lastReviewedAt: r.sched?.lastReviewedAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export interface NewCard {
  type: CardRow['type'];
  front: string;
  back: string;
  tags?: string[];
  subjectNodeId?: string | null;
  topicNodeId?: string | null;
  /** Local date `YYYY-MM-DD` the card first comes up; default today. */
  startDate?: string;
  sourceType?: CardRow['sourceType'];
  sourceRef?: CardSourceRef | null;
  sourceKey?: string | null;
  sourceSnapshot?: CardSourceSnapshot | null;
  createdBy?: CardRow['createdBy'];
  isSample?: boolean;
}

export interface CardQuery {
  state?: 'active' | CardRow['state'];
  due?: 'today' | 'overdue' | 'upcoming';
  type?: CardRow['type'];
  subject?: string;
  q?: string;
  cursor?: number;
  limit: number;
}

/** Midnight (user's zone) of a `YYYY-MM-DD` local date. */
export function startOfDate(date: string, now: Date, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const today = startOfLocalDay(now, tz, 0);
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(today).split('-').map(Number);
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(todayKey[0], todayKey[1] - 1, todayKey[2])) / 86_400_000);
  return startOfLocalDay(now, tz, diff);
}

@Injectable()
export class CardsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async count(ex: Db, userId: string): Promise<number> {
    const [r] = await ex
      .select({ n: sql<number>`count(*)::int` })
      .from(cards)
      .where(and(eq(cards.userId, userId), isNull(cards.deletedAt)));
    return r.n;
  }

  /** Inserts a card and its schedule row. The caller has already checked dedupe and limits. */
  async insert(ex: Db, userId: string, tz: string, input: NewCard, now = new Date()): Promise<string> {
    const id = newId();
    await ex.insert(cards).values({
      id,
      userId,
      type: input.type,
      front: input.front,
      back: input.back,
      tags: input.tags ?? [],
      subjectNodeId: input.subjectNodeId ?? null,
      topicNodeId: input.topicNodeId ?? null,
      sourceType: input.sourceType ?? null,
      sourceRef: input.sourceRef ?? null,
      sourceKey: input.sourceKey ?? null,
      sourceSnapshot: input.sourceSnapshot ?? null,
      createdBy: input.createdBy ?? 'user',
      isSample: input.isSample ?? false,
      state: 'new',
    });
    await ex.insert(cardSchedule).values({
      cardId: id,
      userId,
      dueAt: input.startDate ? startOfDate(input.startDate, now, tz) : startOfLocalDay(now, tz, 0),
      ease: START_EASE,
    });
    return id;
  }

  async create(userId: string, tz: string, input: NewCard): Promise<CardView> {
    if ((await this.count(this.db, userId)) >= MAX_CARDS) throw new AppError(409, 'limit_reached', `You can keep at most ${MAX_CARDS} cards`);
    const id = await this.insert(this.db, userId, tz, {
      ...input,
      sourceType: null,
      sourceRef: null,
      sourceKey: null,
      sourceSnapshot: null,
      createdBy: 'user',
      isSample: false,
    });
    return this.get(userId, id);
  }

  private base() {
    return this.db
      .select(cardSelect)
      .from(cards)
      .leftJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .leftJoin(subjectNode, eq(subjectNode.id, cards.subjectNodeId))
      .leftJoin(topicNode, eq(topicNode.id, cards.topicNodeId));
  }

  async get(userId: string, id: string): Promise<CardView> {
    const [r] = await this.base().where(and(eq(cards.id, id), eq(cards.userId, userId), isNull(cards.deletedAt)));
    if (!r) throw notFound();
    return toView(r);
  }

  /** The card row only, owned by the user and not deleted; 404 otherwise. */
  async owned(ex: Db, userId: string, id: string): Promise<CardRow> {
    const [c] = await ex
      .select()
      .from(cards)
      .where(and(eq(cards.id, id), eq(cards.userId, userId), isNull(cards.deletedAt)));
    if (!c) throw notFound();
    return c;
  }

  async list(userId: string, tz: string, q: CardQuery, now = new Date()): Promise<{ cards: CardView[]; nextCursor: string | null; total: number }> {
    const where: SQL[] = [eq(cards.userId, userId), isNull(cards.deletedAt)];
    if (q.state === 'active') where.push(inArray(cards.state, ['new', 'learning', 'review', 'relearning']));
    else if (q.state) where.push(eq(cards.state, q.state));
    else where.push(sql`${cards.state} <> 'archived'`);
    if (q.type) where.push(eq(cards.type, q.type));
    if (q.subject) where.push(eq(cards.subjectNodeId, q.subject));
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push(or(ilike(cards.front, like), ilike(cards.back, like))!);
    }
    if (q.due) {
      const today = startOfLocalDay(now, tz, 0);
      const tomorrow = startOfLocalDay(now, tz, 1);
      where.push(inArray(cards.state, ['new', 'learning', 'review', 'relearning']));
      if (q.due === 'today') where.push(lt(cardSchedule.dueAt, tomorrow));
      else if (q.due === 'overdue') where.push(lt(cardSchedule.dueAt, today));
      else where.push(sql`${cardSchedule.dueAt} >= ${tomorrow}`);
    }
    const [{ total }] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(cards)
      .leftJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .where(and(...where));
    const offset = q.cursor ?? 0;
    const rows = await this.base()
      .where(and(...where))
      .orderBy(q.due ? asc(cardSchedule.dueAt) : desc(cards.createdAt), desc(cards.id))
      .limit(q.limit + 1)
      .offset(offset);
    const page = rows.slice(0, q.limit);
    return { cards: page.map(toView), nextCursor: rows.length > q.limit ? String(offset + q.limit) : null, total };
  }

  async update(
    userId: string,
    id: string,
    patch: { front?: string; back?: string; tags?: string[]; type?: CardRow['type']; subjectNodeId?: string | null; topicNodeId?: string | null },
  ): Promise<CardView> {
    const c = await this.owned(this.db, userId, id);
    // A mistake card is bound to its question: only the wording and tags may change.
    const set: Partial<typeof cards.$inferInsert> = { updatedAt: new Date() };
    if (patch.front !== undefined && patch.front !== c.front) set.front = patch.front;
    if (patch.back !== undefined && patch.back !== c.back) set.back = patch.back;
    // Words the student changed are theirs: a later "update from source" must not overwrite them.
    if ((set.front !== undefined || set.back !== undefined) && c.createdBy === 'rule') set.createdBy = 'user';
    if (patch.tags !== undefined) set.tags = patch.tags;
    if (patch.type !== undefined && c.type !== 'mistake' && patch.type !== 'mistake') set.type = patch.type;
    if (patch.subjectNodeId !== undefined) set.subjectNodeId = patch.subjectNodeId;
    if (patch.topicNodeId !== undefined) set.topicNodeId = patch.topicNodeId;
    await this.db.update(cards).set(set).where(eq(cards.id, id));
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.owned(this.db, userId, id);
    // Soft delete frees the source key, so the same passage can be turned into a card again.
    await this.db.update(cards).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(cards.id, id));
  }

  /** suspend: out of every queue until unsuspended. archive: kept, hidden from lists and queues. */
  async setState(userId: string, id: string, action: 'suspend' | 'unsuspend' | 'archive' | 'unarchive'): Promise<CardView> {
    const c = await this.owned(this.db, userId, id);
    const [s] = await this.db.select().from(cardSchedule).where(eq(cardSchedule.cardId, id));
    const resume = (): CardRow['state'] => (!s || s.reps === 0 ? 'new' : 'review');
    let next: CardRow['state'] = c.state;
    if (action === 'suspend' && c.state !== 'archived') next = 'suspended';
    else if (action === 'archive') next = 'archived';
    else if ((action === 'unsuspend' && c.state === 'suspended') || (action === 'unarchive' && c.state === 'archived')) next = resume();
    await this.db.update(cards).set({ state: next, updatedAt: new Date() }).where(eq(cards.id, id));
    return this.get(userId, id);
  }

  /** Moves the due date to the start of a local date. Suspended or archived cards cannot be rescheduled. */
  async reschedule(userId: string, tz: string, id: string, date: string, now = new Date()): Promise<CardView> {
    const c = await this.owned(this.db, userId, id);
    if (c.state === 'suspended' || c.state === 'archived') throw new AppError(409, 'invalid_state', 'Resume this card before rescheduling it');
    await this.db
      .update(cardSchedule)
      .set({ dueAt: startOfDate(date, now, tz) })
      .where(eq(cardSchedule.cardId, id));
    await this.db.update(cards).set({ updatedAt: new Date() }).where(eq(cards.id, id));
    return this.get(userId, id);
  }

  /** One action on up to 100 cards the user owns. Cards that are not theirs are skipped and counted, never touched. */
  async bulk(
    userId: string,
    tz: string,
    input: { ids: string[]; action: 'suspend' | 'unsuspend' | 'archive' | 'unarchive' | 'delete' | 'tag' | 'reschedule'; tag?: string; date?: string },
    now = new Date(),
  ): Promise<{ updated: number; skipped: number }> {
    const mine = await this.db
      .select({ id: cards.id })
      .from(cards)
      .where(and(eq(cards.userId, userId), isNull(cards.deletedAt), inArray(cards.id, input.ids)));
    let updated = 0;
    for (const { id } of mine) {
      try {
        if (input.action === 'delete') await this.remove(userId, id);
        else if (input.action === 'tag') {
          const c = await this.owned(this.db, userId, id);
          const merged = [...new Set([...c.tags, input.tag!])];
          if (merged.length > 10) continue;
          await this.db.update(cards).set({ tags: merged, updatedAt: new Date() }).where(eq(cards.id, id));
        } else if (input.action === 'reschedule') await this.reschedule(userId, tz, id, input.date!, now);
        else await this.setState(userId, id, input.action);
        updated += 1;
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
      }
    }
    return { updated, skipped: input.ids.length - updated };
  }

  /** Whether a view is due by the end of today (used for counts). */
  isDue(v: CardView, tz: string, now = new Date()): boolean {
    return !!v.dueAt && isDueToday(new Date(v.dueAt), now, tz);
  }
}
