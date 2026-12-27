import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DB, Db } from '../db/db.module';
import { cardSchedule, cards, reviewLogs } from '../db/schema/revision';
import { CardsService } from './cards.service';
import { SessionsService } from './sessions.service';
import { startOfLocalDay, localDateKey } from './time';

export const MIN_FOR_TRENDS = 20;
const ACTIVE = ['new', 'learning', 'review', 'relearning'] as const;

@Injectable()
export class OverviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cardsService: CardsService,
    private readonly sessions: SessionsService,
  ) {}

  async overview(userId: string, tz: string, now = new Date()) {
    const today = startOfLocalDay(now, tz, 0);
    const tomorrow = startOfLocalDay(now, tz, 1);
    const rows = await this.db
      .select({ id: cards.id, state: cards.state, type: cards.type, subject: cards.subjectNodeId, dueAt: cardSchedule.dueAt })
      .from(cards)
      .innerJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .where(and(eq(cards.userId, userId), isNull(cards.deletedAt), inArray(cards.state, [...ACTIVE])));
    const due = rows.filter((r) => r.dueAt < tomorrow);
    const overdue = due.filter((r) => r.dueAt < today);
    const dueNew = due.filter((r) => r.state === 'new');
    const [prefs, done, resume] = await Promise.all([
      this.sessions.prefs(userId),
      this.sessions.doneToday(this.db, userId, tz, now),
      this.sessions.resumable(userId, now),
    ]);
    const dueReviews = due.length - dueNew.length;
    // What a "Start review" would offer today: due cards inside the daily limits.
    const toReview =
      Math.min(dueReviews, Math.max(0, prefs.dailyReviewLimit - done.reviews)) + Math.min(dueNew.length, Math.max(0, prefs.newLimit - done.fresh));

    const subjectIds = [...new Set(rows.map((r) => r.subject).filter((s): s is string => !!s))];
    const titles = subjectIds.length
      ? await this.db.execute(
          sql`select id, title from catalog.syllabus_nodes where id in (${sql.join(
            subjectIds.map((i) => sql`${i}::uuid`),
            sql`, `,
          )})`,
        )
      : { rows: [] };
    const title = new Map((titles.rows as { id: string; title: string }[]).map((r) => [r.id, r.title]));
    const bySubject = subjectIds.map((id) => {
      const mine = rows.filter((r) => r.subject === id);
      return { id, title: title.get(id) ?? '', total: mine.length, due: mine.filter((r) => r.dueAt < tomorrow).length };
    });

    const first = await this.cardsService.list(userId, tz, { state: 'active', due: 'today', limit: 5 }, now);
    return {
      today: { due: due.length, overdue: overdue.length, newCards: dueNew.length, toReview, doneToday: done.reviews + done.fresh },
      limits: {
        dailyReviewLimit: prefs.dailyReviewLimit,
        newLimit: prefs.newLimit,
        reviewsLeft: Math.max(0, prefs.dailyReviewLimit - done.reviews),
        newLeft: Math.max(0, prefs.newLimit - done.fresh),
      },
      scheduled: { total: rows.length, upcoming: rows.length - due.length },
      mistakes: { total: rows.filter((r) => r.type === 'mistake').length, due: due.filter((r) => r.type === 'mistake').length },
      subjects: bySubject.sort((a, b) => b.due - a.due || a.title.localeCompare(b.title)),
      items: first.cards,
      resume,
    };
  }

  /** How many cards fall due on each of the next `days` local days; overdue cards count on day 0. */
  async schedule(userId: string, tz: string, days: number, now = new Date()) {
    const end = startOfLocalDay(now, tz, days);
    const today = startOfLocalDay(now, tz, 0);
    const rows = await this.db
      .select({ dueAt: cardSchedule.dueAt })
      .from(cards)
      .innerJoin(cardSchedule, eq(cardSchedule.cardId, cards.id))
      .where(and(eq(cards.userId, userId), isNull(cards.deletedAt), inArray(cards.state, [...ACTIVE]), sql`${cardSchedule.dueAt} < ${end}`));
    const out = Array.from({ length: days }, (_, i) => ({ date: localDateKey(startOfLocalDay(now, tz, i), tz), count: 0 }));
    for (const r of rows) {
      const i = r.dueAt < today ? 0 : Math.min(days - 1, Math.floor((r.dueAt.getTime() - today.getTime()) / 86_400_000));
      // Day lengths can differ by an hour around daylight saving, so settle the bucket against real day starts.
      let k = i;
      while (k > 0 && r.dueAt < startOfLocalDay(now, tz, k)) k -= 1;
      while (k < days - 1 && r.dueAt >= startOfLocalDay(now, tz, k + 1)) k += 1;
      out[k].count += 1;
    }
    return { days: out, total: out.reduce((n, d) => n + d.count, 0) };
  }

  /**
   * How revision is going over the last `days` days: reviews per day, how often cards were remembered, the streak, and which
   * subjects were forgotten most. Retention is withheld until there are at least MIN_FOR_TRENDS reviews, because a percentage of a
   * handful of answers says nothing.
   */
  async trends(userId: string, tz: string, days: number, now = new Date()) {
    const from = startOfLocalDay(now, tz, -(days - 1));
    const logs = await this.db
      .select({ ratedAt: reviewLogs.ratedAt, rating: reviewLogs.rating, timeMs: reviewLogs.timeMs, subject: cards.subjectNodeId })
      .from(reviewLogs)
      .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
      .where(and(eq(reviewLogs.userId, userId), isNull(reviewLogs.undoneAt), sql`${reviewLogs.ratedAt} >= ${from}`));
    const perDay = new Map<string, number>();
    for (const l of logs) perDay.set(localDateKey(l.ratedAt, tz), (perDay.get(localDateKey(l.ratedAt, tz)) ?? 0) + 1);
    const byDay = Array.from({ length: days }, (_, i) => {
      const date = localDateKey(startOfLocalDay(now, tz, i - (days - 1)), tz);
      return { date, count: perDay.get(date) ?? 0 };
    });

    // Streak: consecutive days with a review, ending today (or yesterday when nothing is done yet today). Looks back up to a year.
    const yearAgo = startOfLocalDay(now, tz, -365);
    const all = await this.db
      .select({ ratedAt: reviewLogs.ratedAt })
      .from(reviewLogs)
      .where(and(eq(reviewLogs.userId, userId), isNull(reviewLogs.undoneAt), sql`${reviewLogs.ratedAt} >= ${yearAgo}`));
    const active = new Set(all.map((l) => localDateKey(l.ratedAt, tz)));
    let streak = 0;
    let k = active.has(localDateKey(startOfLocalDay(now, tz, 0), tz)) ? 0 : -1;
    while (active.has(localDateKey(startOfLocalDay(now, tz, k), tz))) {
      streak += 1;
      k -= 1;
    }

    const total = logs.length;
    const remembered = logs.filter((l) => l.rating === 'good' || l.rating === 'easy').length;
    const forgot = new Map<string, number>();
    for (const l of logs) if (l.rating === 'again' && l.subject) forgot.set(l.subject, (forgot.get(l.subject) ?? 0) + 1);
    const ids = [...forgot.keys()];
    const titles = new Map<string, string>();
    if (ids.length) {
      const res = await this.db.execute(
        sql`SELECT id, title FROM catalog.syllabus_nodes WHERE id IN (${sql.join(
          ids.map((i) => sql`${i}::uuid`),
          sql`, `,
        )})`,
      );
      for (const r of res.rows as unknown as { id: string; title: string }[]) titles.set(r.id, r.title);
    }
    return {
      days,
      enough: total >= MIN_FOR_TRENDS,
      minReviews: MIN_FOR_TRENDS,
      reviews: total,
      timeMs: logs.reduce((n, l) => n + (l.timeMs ?? 0), 0),
      retention: total >= MIN_FOR_TRENDS ? Math.round((remembered / total) * 100) : null,
      streak,
      byDay,
      hardest: [...forgot.entries()]
        .map(([id, forgotCount]) => ({ id, title: titles.get(id) ?? '', forgot: forgotCount }))
        .sort((a, b) => b.forgot - a.forgot || a.title.localeCompare(b.title))
        .slice(0, 5),
    };
  }
}
