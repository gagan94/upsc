import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DB, Db } from '../db/db.module';
import { cardSchedule, cards } from '../db/schema/revision';
import { CardsService } from './cards.service';
import { SessionsService } from './sessions.service';
import { startOfLocalDay, localDateKey } from './time';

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
}
