import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, lt, SQL, sql } from 'drizzle-orm';
import { afterCursor, cursorTs, Cursor, encodeCursor } from '../common/cursor';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { users } from '../db/schema';
import {
  availabilityBlocks,
  availabilityRules,
  bookings,
  mentorProfiles,
  mentorReviews,
} from '../db/schema/mentorship';
import { HORIZON_DAYS, generateSlots } from './slots';

export const MENTOR_TIMEZONE = 'Asia/Kolkata';

export interface MentorCard {
  id: string;
  name: string;
  headline: string;
  expertiseTags: string[];
  languages: string[];
  sessionMinutes: number;
  ratingAvg: number | null;
  ratingCount: number;
  nextSlot: string | null;
  isSample: boolean;
}

export interface MentorFilters {
  q?: string;
  expertise?: string;
  language?: string;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class MentorsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private readonly isMentor = sql`'mentor' = any(${users.roles})`;

  private readonly ratingCount = sql<number>`(select count(*)::int from mentorship.mentor_reviews r where r.mentor_id = ${mentorProfiles.userId} and r.status = 'visible')`;
  private readonly ratingSum = sql<number | null>`(select avg(r.stars)::float8 from mentorship.mentor_reviews r where r.mentor_id = ${mentorProfiles.userId} and r.status = 'visible')`;

  private async card(row: {
    id: string;
    name: string | null;
    headline: string;
    expertiseTags: string[];
    languages: string[];
    sessionMinutes: number;
    ratingAvg: number | null;
    ratingCount: number;
    isSample: boolean;
  }, now: Date): Promise<MentorCard> {
    const next = await this.nextSlot(row.id, now);
    return {
      id: row.id,
      name: row.name ?? 'Mentor',
      headline: row.headline,
      expertiseTags: row.expertiseTags,
      languages: row.languages,
      sessionMinutes: row.sessionMinutes,
      ratingAvg: row.ratingCount > 0 && row.ratingAvg !== null ? Math.round(row.ratingAvg * 10) / 10 : null,
      ratingCount: row.ratingCount,
      nextSlot: next ? next.toISOString() : null,
      isSample: row.isSample,
    };
  }

  private readonly cardColumns = {
    id: mentorProfiles.userId,
    name: users.name,
    headline: mentorProfiles.headline,
    expertiseTags: mentorProfiles.expertiseTags,
    languages: mentorProfiles.languages,
    sessionMinutes: mentorProfiles.sessionMinutes,
    isSample: mentorProfiles.isSample,
    ratingCount: this.ratingCount,
    ratingAvg: this.ratingSum,
  };

  async list(filters: MentorFilters, cursor: Cursor | null, limit: number, now = new Date()) {
    const conds: (SQL | undefined)[] = [this.isMentor, eq(mentorProfiles.acceptsNew, true)];
    if (filters.q) {
      const like = `%${escapeLike(filters.q)}%`;
      conds.push(sql`(${users.name} ilike ${like} or ${mentorProfiles.headline} ilike ${like})`);
    }
    if (filters.expertise) conds.push(sql`${filters.expertise} = any(${mentorProfiles.expertiseTags})`);
    if (filters.language) conds.push(sql`${filters.language} = any(${mentorProfiles.languages})`);
    conds.push(afterCursor(mentorProfiles.createdAt, mentorProfiles.userId, cursor));
    const rows = await this.db
      .select({ ...this.cardColumns, cursorTs: cursorTs(mentorProfiles.createdAt) })
      .from(mentorProfiles)
      .innerJoin(users, eq(users.id, mentorProfiles.userId))
      .where(and(...conds))
      .orderBy(asc(mentorProfiles.createdAt), asc(mentorProfiles.userId))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      mentors: await Promise.all(page.map((r) => this.card(r, now))),
      nextCursor: rows.length > limit && last ? encodeCursor(last.cursorTs, last.id) : null,
    };
  }

  async profile(mentorId: string, now = new Date()) {
    const [row] = await this.db
      .select({ ...this.cardColumns, bio: mentorProfiles.bio })
      .from(mentorProfiles)
      .innerJoin(users, eq(users.id, mentorProfiles.userId))
      .where(and(eq(mentorProfiles.userId, mentorId), this.isMentor));
    if (!row) throw new AppError(404, 'not_found', 'Mentor not found');
    const reviews = await this.db
      .select({
        stars: mentorReviews.stars,
        body: mentorReviews.body,
        createdAt: mentorReviews.createdAt,
        studentName: users.name,
      })
      .from(mentorReviews)
      .innerJoin(users, eq(users.id, mentorReviews.studentId))
      .where(and(eq(mentorReviews.mentorId, mentorId), eq(mentorReviews.status, 'visible')))
      .orderBy(desc(mentorReviews.createdAt), desc(mentorReviews.bookingId))
      .limit(20);
    const { bio, ...cardRow } = row;
    return {
      ...(await this.card(cardRow, now)),
      bio,
      reviews: reviews.map((r) => ({
        stars: r.stars,
        body: r.body,
        createdAt: r.createdAt.toISOString(),
        studentFirstName: (r.studentName ?? '').trim().split(/\s+/)[0] || 'Student',
      })),
    };
  }

  /** Bookable slots in [from, to] for a mentor; empty for unknown or not-accepting mentors. */
  async slotsFor(mentorId: string, from: Date, to: Date, now: Date) {
    const [p] = await this.db
      .select({
        sessionMinutes: mentorProfiles.sessionMinutes,
        timezone: mentorProfiles.timezone,
        acceptsNew: mentorProfiles.acceptsNew,
      })
      .from(mentorProfiles)
      .where(eq(mentorProfiles.userId, mentorId));
    if (!p || !p.acceptsNew) return [];
    const [rules, blocks, booked] = await Promise.all([
      this.db
        .select({
          weekday: availabilityRules.weekday,
          startMinute: availabilityRules.startMinute,
          endMinute: availabilityRules.endMinute,
        })
        .from(availabilityRules)
        .where(eq(availabilityRules.mentorId, mentorId)),
      this.db
        .select({ d: availabilityBlocks.blockDate })
        .from(availabilityBlocks)
        .where(eq(availabilityBlocks.mentorId, mentorId)),
      this.db
        .select({ start: bookings.startAt, end: bookings.endAt })
        .from(bookings)
        .where(
          and(
            eq(bookings.mentorId, mentorId),
            inArray(bookings.status, ['confirmed', 'completed']),
            lt(bookings.startAt, to),
            gt(bookings.endAt, from),
          ),
        ),
    ]);
    return generateSlots({
      rules,
      blockedDates: blocks.map((b) => b.d),
      booked,
      sessionMinutes: p.sessionMinutes,
      tz: p.timezone,
      from,
      to,
      now,
    });
  }

  async nextSlot(mentorId: string, now: Date): Promise<Date | null> {
    const slots = await this.slotsFor(mentorId, now, new Date(now.getTime() + HORIZON_DAYS * 86_400_000), now);
    return slots[0]?.start ?? null;
  }
}
