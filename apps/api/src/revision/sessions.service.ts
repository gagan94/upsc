import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import {
  cardSchedule,
  cards,
  reviewLogs,
  revisionPrefs,
  revisionSessions,
  sessionCards,
  type REVIEW_RATINGS,
  type REVISION_SESSION_SOURCES,
} from '../db/schema/revision';
import { CardsService, toView, cardSelect, type CardRow, type CardView } from './cards.service';
import { overdueRatio, schedule, SCHEDULER_VERSION, type CardKind, type Rating } from './scheduler';
import { startOfLocalDay } from './time';
import { subjectNodeAlias, topicNodeAlias } from './aliases';

export const PAUSE_EXPIRY_MS = 24 * 3600_000;
export const DEFAULT_PREFS = { dailyReviewLimit: 30, newLimit: 10 };
/** A card forgotten this many times in one session leaves it, so a session can always end. It stays due. */
export const MAX_FORGOT_PER_SESSION = 2;
const ACTIVE_STATES = ['new', 'learning', 'review', 'relearning'] as const;

export interface SessionConfig {
  source: (typeof REVISION_SESSION_SOURCES)[number];
  size: number;
  subjectNodeId?: string;
  noteIds?: string[];
  activityId?: string;
}
type Log = typeof reviewLogs.$inferSelect;
type SessionRow = typeof revisionSessions.$inferSelect;

export interface SessionView {
  id: string;
  source: SessionRow['source'];
  status: SessionRow['status'];
  startedAt: string;
  total: number;
  answered: number;
  /** Rated "Forgot" at least once and still coming back this session. */
  remaining: number;
  currentCardId: string | null;
  cards: (CardView & { answeredAt: string | null; rating: Rating | null; forgot: number })[];
}
export interface AnswerResult {
  session: { id: string; status: SessionRow['status']; total: number; answered: number; remaining: number; currentCardId: string | null };
  card: { id: string; state: CardRow['state']; dueAt: string; intervalDays: number };
  /** True when this request repeated an earlier one (same client sequence) and changed nothing. */
  replayed: boolean;
}

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cardsService: CardsService,
  ) {}

  async prefs(userId: string) {
    const [p] = await this.db.select().from(revisionPrefs).where(eq(revisionPrefs.userId, userId));
    return {
      dailyReviewLimit: p?.dailyReviewLimit ?? DEFAULT_PREFS.dailyReviewLimit,
      newLimit: p?.newLimit ?? DEFAULT_PREFS.newLimit,
      reminderTime: p?.reminderTime?.slice(0, 5) ?? null,
    };
  }

  async setPrefs(userId: string, input: { dailyReviewLimit?: number; newLimit?: number; reminderTime?: string | null }) {
    const cur = await this.prefs(userId);
    const next = { ...cur, ...input };
    await this.db
      .insert(revisionPrefs)
      .values({ userId, dailyReviewLimit: next.dailyReviewLimit, newLimit: next.newLimit, reminderTime: next.reminderTime })
      .onConflictDoUpdate({
        target: revisionPrefs.userId,
        set: { dailyReviewLimit: next.dailyReviewLimit, newLimit: next.newLimit, reminderTime: next.reminderTime },
      });
    return this.prefs(userId);
  }

  /** How many cards the user has already reviewed (and met for the first time) today, in their time zone. */
  async doneToday(ex: Db, userId: string, tz: string, now: Date): Promise<{ reviews: number; fresh: number }> {
    const from = startOfLocalDay(now, tz, 0);
    const rows = await ex
      .select({ cardId: reviewLogs.cardId, prev: reviewLogs.prevState })
      .from(reviewLogs)
      .where(and(eq(reviewLogs.userId, userId), isNull(reviewLogs.undoneAt), sql`${reviewLogs.ratedAt} >= ${from}`));
    const fresh = new Set(rows.filter((r) => r.prev === 'new').map((r) => r.cardId));
    const reviews = new Set(rows.filter((r) => r.prev !== 'new' && !fresh.has(r.cardId)).map((r) => r.cardId));
    return { reviews: reviews.size, fresh: fresh.size };
  }

  // ---- building a session ----------------------------------------------------------------------------------------

  private async candidates(userId: string, tz: string, cfg: SessionConfig, now: Date) {
    const where: SQL[] = [eq(cards.userId, userId), isNull(cards.deletedAt), inArray(cards.state, [...ACTIVE_STATES])];
    if (cfg.source === 'subject' && cfg.subjectNodeId) where.push(eq(cards.subjectNodeId, cfg.subjectNodeId));
    if (cfg.source === 'wrong_questions') where.push(eq(cards.type, 'mistake'));
    if (cfg.source === 'bookmarked') where.push(eq(cards.sourceType, 'question'));
    if (cfg.source === 'notes')
      where.push(
        and(
          inArray(cards.sourceType, ['note_source', 'note_section']),
          inArray(sql`${cards.sourceRef}->>'parentId'`, cfg.noteIds?.length ? cfg.noteIds : ['']),
        )!,
      );
    if (cfg.source === 'lesson' && cfg.activityId) where.push(and(eq(cards.sourceType, 'lesson'), sql`${cards.sourceRef}->>'parentId' = ${cfg.activityId}`)!);
    const rows = await this.db
      .select({ id: cards.id, state: cards.state, type: cards.type, dueAt: cardSchedule.dueAt, interval: cardSchedule.intervalDays })
      .from(cards)
      .innerJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .where(and(...where));
    const tomorrow = startOfLocalDay(now, tz, 1).getTime();
    return rows.map((r) => ({ ...r, due: r.dueAt.getTime() < tomorrow, ratio: overdueRatio(r.dueAt, r.interval, now, tz) }));
  }

  /** The cards for a session: due cards first (most overdue first), then new ones, within today's limits when drawing the due queue. */
  async buildQueue(userId: string, tz: string, cfg: SessionConfig, now: Date): Promise<string[]> {
    const all = await this.candidates(userId, tz, cfg, now);
    const byOverdue = (a: (typeof all)[number], b: (typeof all)[number]) => b.ratio - a.ratio || a.dueAt.getTime() - b.dueAt.getTime();
    const dueReviews = all.filter((c) => c.due && c.state !== 'new').sort(byOverdue);
    const dueNew = all.filter((c) => c.due && c.state === 'new').sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    let reviews = dueReviews;
    let fresh = dueNew;
    if (cfg.source === 'due') {
      const [prefs, done] = await Promise.all([this.prefs(userId), this.doneToday(this.db, userId, tz, now)]);
      reviews = dueReviews.slice(0, Math.max(0, prefs.dailyReviewLimit - done.reviews));
      fresh = dueNew.slice(0, Math.max(0, prefs.newLimit - done.fresh));
    }
    let picked = [...reviews, ...fresh];
    // A custom session may also practise cards that are not due yet, soonest first.
    if (cfg.source !== 'due' && picked.length < cfg.size) {
      const rest = all.filter((c) => !c.due).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
      picked = [...picked, ...rest];
    }
    return picked.slice(0, cfg.size).map((c) => c.id);
  }

  async create(userId: string, tz: string, cfg: SessionConfig, now = new Date()): Promise<SessionView> {
    const queue = await this.buildQueue(userId, tz, cfg, now);
    if (queue.length === 0) throw new AppError(409, 'nothing_to_review', 'There are no cards to review for this session');
    const id = newId();
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      // One session at a time: starting a new one closes the old one.
      await t
        .update(revisionSessions)
        .set({ status: 'abandoned', endedAt: now })
        .where(and(eq(revisionSessions.userId, userId), inArray(revisionSessions.status, ['active', 'paused'])));
      await t
        .insert(revisionSessions)
        .values({ id, userId, source: cfg.source, config: cfg as unknown as Record<string, unknown>, status: 'active', startedAt: now });
      await t.insert(sessionCards).values(queue.map((cardId, ordinal) => ({ sessionId: id, cardId, ordinal })));
    });
    return this.get(userId, id, now);
  }

  // ---- reading -----------------------------------------------------------------------------------------------------

  private async owned(ex: Db, userId: string, id: string, now: Date): Promise<SessionRow> {
    const [s] = await ex
      .select()
      .from(revisionSessions)
      .where(and(eq(revisionSessions.id, id), eq(revisionSessions.userId, userId)));
    if (!s) throw new AppError(404, 'not_found', 'Session not found');
    // A paused session that has waited more than a day is closed.
    if (s.status === 'paused' && s.pausedAt && now.getTime() - s.pausedAt.getTime() > PAUSE_EXPIRY_MS) {
      await ex.update(revisionSessions).set({ status: 'abandoned', endedAt: now }).where(eq(revisionSessions.id, id));
      return { ...s, status: 'abandoned', endedAt: now };
    }
    return s;
  }

  /** How often each card of a session has been rated Forgot (undone ratings do not count). */
  private async forgotten(ex: Db, sessionId: string): Promise<Map<string, number>> {
    const rows = await ex
      .select({ cardId: reviewLogs.cardId, n: sql<number>`count(*)::int` })
      .from(reviewLogs)
      .where(and(eq(reviewLogs.sessionId, sessionId), eq(reviewLogs.rating, 'again'), isNull(reviewLogs.undoneAt)))
      .groupBy(reviewLogs.cardId);
    return new Map(rows.map((r) => [r.cardId, r.n]));
  }

  private progress(rows: { answeredAt: Date | null; ordinal: number; cardId: string }[]) {
    const open = rows.filter((r) => !r.answeredAt).sort((a, b) => a.ordinal - b.ordinal);
    return { total: rows.length, answered: rows.length - open.length, remaining: open.length, currentCardId: open[0]?.cardId ?? null };
  }

  async get(userId: string, id: string, now = new Date()): Promise<SessionView> {
    const s = await this.owned(this.db, userId, id, now);
    const rows = await this.db
      .select({ ...cardSelect, answeredAt: sessionCards.answeredAt, rating: sessionCards.rating, ordinal: sessionCards.ordinal })
      .from(sessionCards)
      .innerJoin(cards, eq(cards.id, sessionCards.cardId))
      .leftJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .leftJoin(subjectNodeAlias, eq(subjectNodeAlias.id, cards.subjectNodeId))
      .leftJoin(topicNodeAlias, eq(topicNodeAlias.id, cards.topicNodeId))
      .where(eq(sessionCards.sessionId, id))
      .orderBy(asc(sessionCards.ordinal));
    const p = this.progress(rows.map((r) => ({ answeredAt: r.answeredAt, ordinal: r.ordinal, cardId: r.card.id })));
    const lapses = await this.forgotten(this.db, id);
    return {
      id: s.id,
      source: s.source,
      status: s.status,
      startedAt: s.startedAt.toISOString(),
      ...p,
      cards: rows.map((r) => ({ ...toView(r), answeredAt: r.answeredAt?.toISOString() ?? null, rating: r.rating, forgot: lapses.get(r.card.id) ?? 0 })),
    };
  }

  /** The user's unfinished session, if any (for "Resume session"). */
  async resumable(userId: string, now = new Date()): Promise<{ id: string; status: SessionRow['status']; total: number; answered: number } | null> {
    const rows = await this.db
      .select()
      .from(revisionSessions)
      .where(and(eq(revisionSessions.userId, userId), inArray(revisionSessions.status, ['active', 'paused'])))
      .orderBy(desc(revisionSessions.startedAt))
      .limit(1);
    if (!rows[0]) return null;
    const s = await this.owned(this.db, userId, rows[0].id, now);
    if (s.status === 'abandoned') return null;
    const cs = await this.db
      .select({ answeredAt: sessionCards.answeredAt, ordinal: sessionCards.ordinal, cardId: sessionCards.cardId })
      .from(sessionCards)
      .where(eq(sessionCards.sessionId, s.id));
    const p = this.progress(cs);
    return { id: s.id, status: s.status, total: p.total, answered: p.answered };
  }

  // ---- answering ---------------------------------------------------------------------------------------------------

  async answer(
    userId: string,
    tz: string,
    sessionId: string,
    input: { cardId: string; rating: Rating; clientSeq: number; timeMs?: number },
    now = new Date(),
  ): Promise<AnswerResult> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      // Lock the session so two answers at once are handled one after the other.
      const [locked] = await t
        .select()
        .from(revisionSessions)
        .where(and(eq(revisionSessions.id, sessionId), eq(revisionSessions.userId, userId)))
        .for('update');
      if (!locked) throw new AppError(404, 'not_found', 'Session not found');
      const s = await this.owned(t, userId, sessionId, now);
      const state = async (c: { id: string }) => {
        const [r] = await t.select({ state: cards.state }).from(cards).where(eq(cards.id, c.id));
        const [sc] = await t.select().from(cardSchedule).where(eq(cardSchedule.cardId, c.id));
        return { state: r.state, sc };
      };
      const result = async (replayed: boolean): Promise<AnswerResult> => {
        const rows = await t
          .select({ answeredAt: sessionCards.answeredAt, ordinal: sessionCards.ordinal, cardId: sessionCards.cardId })
          .from(sessionCards)
          .where(eq(sessionCards.sessionId, sessionId));
        const [st] = await t.select({ status: revisionSessions.status }).from(revisionSessions).where(eq(revisionSessions.id, sessionId));
        const c = await state({ id: input.cardId });
        return {
          session: { id: sessionId, status: st.status, ...this.progress(rows) },
          card: { id: input.cardId, state: c.state, dueAt: c.sc.dueAt.toISOString(), intervalDays: c.sc.intervalDays },
          replayed,
        };
      };
      const [seen] = await t
        .select({ id: reviewLogs.id })
        .from(reviewLogs)
        .where(and(eq(reviewLogs.sessionId, sessionId), eq(reviewLogs.cardId, input.cardId), eq(reviewLogs.clientSeq, input.clientSeq)));
      if (seen) return result(true);
      if (s.status === 'paused') throw new AppError(409, 'session_paused', 'Resume the session to keep reviewing');
      if (s.status !== 'active') throw new AppError(409, 'session_closed', 'This session has ended');
      const [sc] = await t
        .select()
        .from(sessionCards)
        .where(and(eq(sessionCards.sessionId, sessionId), eq(sessionCards.cardId, input.cardId)));
      if (!sc) throw new AppError(404, 'not_found', 'That card is not in this session');
      if (sc.answeredAt) throw new AppError(409, 'already_answered', 'You already answered this card');
      const card = await this.cardsService.owned(t, userId, input.cardId);
      if (card.state === 'suspended' || card.state === 'archived') throw new AppError(409, 'invalid_state', 'This card is no longer in your queue');
      const [cur] = await t.select().from(cardSchedule).where(eq(cardSchedule.cardId, card.id)).for('update');
      const next = schedule(
        { type: card.type as CardKind, state: card.state as 'new', intervalDays: cur.intervalDays, ease: cur.ease, reps: cur.reps, lapses: cur.lapses },
        input.rating,
        now,
        tz,
      );
      await t.insert(reviewLogs).values({
        id: newId(),
        cardId: card.id,
        userId,
        sessionId,
        clientSeq: input.clientSeq,
        ratedAt: now,
        rating: input.rating,
        timeMs: input.timeMs ?? null,
        prevState: card.state as 'new',
        nextState: next.state,
        prevSchedule: { ...cur, dueAt: cur.dueAt.toISOString(), lastReviewedAt: cur.lastReviewedAt?.toISOString() ?? null },
        nextDueAt: next.dueAt,
      });
      await t
        .update(cardSchedule)
        .set({
          dueAt: next.dueAt,
          intervalDays: next.intervalDays,
          ease: next.ease,
          reps: next.reps,
          lapses: next.lapses,
          lastReviewedAt: now,
          schedulerVersion: SCHEDULER_VERSION,
        })
        .where(eq(cardSchedule.cardId, card.id));
      await t.update(cards).set({ state: next.state, updatedAt: now }).where(eq(cards.id, card.id));
      if (input.rating === 'again' && ((await this.forgotten(t, sessionId)).get(card.id) ?? 0) < MAX_FORGOT_PER_SESSION) {
        // It comes round again at the end of this session.
        const [{ max }] = await t
          .select({ max: sql<number>`coalesce(max(${sessionCards.ordinal}), 0)::int` })
          .from(sessionCards)
          .where(eq(sessionCards.sessionId, sessionId));
        await t
          .update(sessionCards)
          .set({ ordinal: max + 1 })
          .where(and(eq(sessionCards.sessionId, sessionId), eq(sessionCards.cardId, card.id)));
      } else {
        await t
          .update(sessionCards)
          .set({ answeredAt: now, rating: input.rating })
          .where(and(eq(sessionCards.sessionId, sessionId), eq(sessionCards.cardId, card.id)));
      }
      const left = await t
        .select({ n: sql<number>`count(*)::int` })
        .from(sessionCards)
        .where(and(eq(sessionCards.sessionId, sessionId), isNull(sessionCards.answeredAt)));
      if (left[0].n === 0) await t.update(revisionSessions).set({ status: 'finished', endedAt: now }).where(eq(revisionSessions.id, sessionId));
      return result(false);
    });
  }

  /** Takes back the most recent rating of this session: restores the card's schedule and puts it back in the queue. */
  async undo(userId: string, sessionId: string, now = new Date()): Promise<AnswerResult> {
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t
        .select()
        .from(revisionSessions)
        .where(and(eq(revisionSessions.id, sessionId), eq(revisionSessions.userId, userId)))
        .for('update');
      const s = await this.owned(t, userId, sessionId, now);
      if (s.status === 'abandoned') throw new AppError(409, 'session_closed', 'This session has ended');
      const [log] = await t
        .select()
        .from(reviewLogs)
        .where(and(eq(reviewLogs.sessionId, sessionId), isNull(reviewLogs.undoneAt)))
        .orderBy(desc(reviewLogs.ratedAt), desc(reviewLogs.id))
        .limit(1);
      if (!log) throw new AppError(409, 'nothing_to_undo', 'There is nothing to undo');
      const prev = log.prevSchedule as { dueAt: string; intervalDays: number; ease: number; reps: number; lapses: number; lastReviewedAt: string | null };
      await t
        .update(cardSchedule)
        .set({
          dueAt: new Date(prev.dueAt),
          intervalDays: prev.intervalDays,
          ease: prev.ease,
          reps: prev.reps,
          lapses: prev.lapses,
          lastReviewedAt: prev.lastReviewedAt ? new Date(prev.lastReviewedAt) : null,
        })
        .where(eq(cardSchedule.cardId, log.cardId));
      await t.update(cards).set({ state: log.prevState, updatedAt: now }).where(eq(cards.id, log.cardId));
      await t.update(reviewLogs).set({ undoneAt: now }).where(eq(reviewLogs.id, log.id));
      // Put the card first in line again, so the user can answer it differently.
      const [{ min }] = await t
        .select({ min: sql<number>`coalesce(min(${sessionCards.ordinal}), 0)::int` })
        .from(sessionCards)
        .where(eq(sessionCards.sessionId, sessionId));
      await t
        .update(sessionCards)
        .set({ answeredAt: null, rating: null, ordinal: min - 1 })
        .where(and(eq(sessionCards.sessionId, sessionId), eq(sessionCards.cardId, log.cardId)));
      if (s.status === 'finished') await t.update(revisionSessions).set({ status: 'active', endedAt: null }).where(eq(revisionSessions.id, sessionId));
      const rows = await t
        .select({ answeredAt: sessionCards.answeredAt, ordinal: sessionCards.ordinal, cardId: sessionCards.cardId })
        .from(sessionCards)
        .where(eq(sessionCards.sessionId, sessionId));
      const [c] = await t.select().from(cardSchedule).where(eq(cardSchedule.cardId, log.cardId));
      return {
        session: { id: sessionId, status: s.status === 'finished' ? 'active' : s.status, ...this.progress(rows) },
        card: { id: log.cardId, state: log.prevState, dueAt: c.dueAt.toISOString(), intervalDays: c.intervalDays },
        replayed: false,
      };
    });
  }

  async setStatus(userId: string, id: string, action: 'pause' | 'resume' | 'finish', now = new Date()): Promise<SessionView> {
    const s = await this.owned(this.db, userId, id, now);
    if (action === 'pause') {
      if (s.status === 'paused') return this.get(userId, id, now);
      if (s.status !== 'active') throw new AppError(409, 'session_closed', 'This session has ended');
      await this.db.update(revisionSessions).set({ status: 'paused', pausedAt: now }).where(eq(revisionSessions.id, id));
    } else if (action === 'resume') {
      if (s.status === 'active') return this.get(userId, id, now);
      if (s.status === 'abandoned' && s.pausedAt) throw new AppError(409, 'session_expired', 'This paused session expired. Start a new one.');
      if (s.status !== 'paused') throw new AppError(409, 'session_closed', 'This session has ended');
      await this.db.update(revisionSessions).set({ status: 'active', pausedAt: null }).where(eq(revisionSessions.id, id));
    } else {
      if (s.status === 'abandoned') throw new AppError(409, 'session_closed', 'This session has ended');
      if (s.status !== 'finished') await this.db.update(revisionSessions).set({ status: 'finished', endedAt: now }).where(eq(revisionSessions.id, id));
    }
    return this.get(userId, id, now);
  }

  async recap(userId: string, id: string, now = new Date()) {
    const s = await this.owned(this.db, userId, id, now);
    const logs: Log[] = await this.db
      .select()
      .from(reviewLogs)
      .where(and(eq(reviewLogs.sessionId, id), isNull(reviewLogs.undoneAt)))
      .orderBy(asc(reviewLogs.ratedAt));
    const counts = { again: 0, hard: 0, good: 0, easy: 0 } as Record<(typeof REVIEW_RATINGS)[number], number>;
    for (const l of logs) counts[l.rating] += 1;
    // The final rating of each card is what counts as "reviewed"; a card rated Forgot first and Good later is reviewed once.
    const last = new Map<string, Log>();
    for (const l of logs) last.set(l.cardId, l);
    const ids = [...last.keys()];
    const next = ids.length
      ? await this.db
          .select({ dueAt: sql<Date>`min(${cardSchedule.dueAt})` })
          .from(cardSchedule)
          .where(inArray(cardSchedule.cardId, ids))
      : [{ dueAt: null }];
    const difficult = [...new Set(logs.filter((l) => l.rating === 'again' || l.rating === 'hard').map((l) => l.cardId))];
    const timeMs = logs.reduce((n, l) => n + (l.timeMs ?? 0), 0);
    const views = difficult.length
      ? (await Promise.all(difficult.map((d) => this.cardsService.get(userId, d).catch(() => null)))).filter((v): v is CardView => !!v)
      : [];
    return {
      session: { id: s.id, status: s.status, source: s.source, startedAt: s.startedAt.toISOString(), endedAt: s.endedAt?.toISOString() ?? null },
      reviewed: last.size,
      ratings: counts,
      timeMs,
      nextDueAt: next[0].dueAt ? new Date(next[0].dueAt as unknown as string).toISOString() : null,
      difficult: views,
    };
  }
}
