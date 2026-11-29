import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { APP_CONFIG, type AppConfig } from '../common/config';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import { bookings, mentorFeedback, mentorProfiles, mentorReviews } from '../db/schema/mentorship';
import { TasksService } from '../planner/tasks.service';
import { MentorsService } from './mentors.service';
import { VIDEO_PROVIDER, type VideoJoin, type VideoProvider } from './video-provider';

export const ROOM_OPENS_BEFORE_MIN = 10;
export const SETTLE_AFTER_END_MIN = 10;
const MIN = 60_000;

export type BookingListStatus = 'upcoming' | 'history';

export interface BookingView {
  id: string;
  status: 'confirmed' | 'completed';
  startAt: string;
  endAt: string;
  goal: string;
  mentor: { id: string; name: string; headline: string; isSample: boolean };
  student: { id: string; name: string };
  feedbackPublished: boolean;
  reviewed: boolean;
  roomOpensAt: string;
}

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    if ((cur as { code?: unknown }).code === '23505') return true;
  }
  return false;
}

const slotTaken = () => new AppError(409, 'slot_taken', 'That slot was just booked by someone else');
const notFound = () => new AppError(404, 'not_found', 'Booking not found');

const mentorUser = alias(users, 'mentor_user');
const studentUser = alias(users, 'student_user');

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mentors: MentorsService,
    private readonly tasks: TasksService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(VIDEO_PROVIDER) private readonly video: VideoProvider,
  ) {}

  private canEnd(b: BookingView, now: Date): boolean {
    return b.status === 'confirmed' && (this.config.demoMode || now.getTime() >= new Date(b.startAt).getTime());
  }

  async room(userId: string, bookingId: string): Promise<{ booking: BookingView; video: VideoJoin; canEnd: boolean; now: string }> {
    const booking = await this.get(userId, bookingId);
    const now = new Date();
    if (!this.config.demoMode && now.getTime() < new Date(booking.roomOpensAt).getTime()) {
      throw new AppError(409, 'room_not_open', 'The session room is not open yet', { opensAt: booking.roomOpensAt });
    }
    const [p] = await this.db
      .select({ link: mentorProfiles.meetingLink })
      .from(mentorProfiles)
      .where(eq(mentorProfiles.userId, booking.mentor.id));
    const role = booking.mentor.id === userId ? 'mentor' : 'student';
    const video = this.video.describe({ id: booking.id, mentorMeetingLink: p?.link ?? null }, { id: userId, role });
    return { booking, video, canEnd: this.canEnd(booking, now), now: now.toISOString() };
  }

  async end(userId: string, bookingId: string): Promise<BookingView> {
    const booking = await this.get(userId, bookingId);
    if (booking.status === 'completed') return booking;
    const now = new Date();
    if (!this.canEnd(booking, now)) {
      throw new AppError(409, 'room_not_open', 'The session has not started yet', { opensAt: booking.roomOpensAt });
    }
    await this.db
      .update(bookings)
      .set({ status: 'completed', completedAt: now })
      .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'confirmed')));
    return this.get(userId, bookingId);
  }

  /** Marks the user's confirmed bookings whose end + 10 min has passed as completed. */
  async settleDue(userId: string, now = new Date()): Promise<void> {
    await this.db
      .update(bookings)
      .set({ status: 'completed', completedAt: sql`${bookings.endAt} + interval '10 minutes'` })
      .where(
        and(
          eq(bookings.status, 'confirmed'),
          sql`${bookings.endAt} + interval '10 minutes' <= ${now}`,
          or(eq(bookings.studentId, userId), eq(bookings.mentorId, userId)),
        ),
      );
  }

  private async views(where: ReturnType<typeof and>, order: ReturnType<typeof asc>[]): Promise<BookingView[]> {
    const rows = await this.db
      .select({
        b: bookings,
        mentorName: mentorUser.name,
        studentName: studentUser.name,
        headline: mentorProfiles.headline,
        isSample: mentorProfiles.isSample,
        feedback: sql<boolean>`exists (select 1 from ${mentorFeedback} f where f.booking_id = ${bookings.id})`,
        reviewed: sql<boolean>`exists (select 1 from ${mentorReviews} r where r.booking_id = ${bookings.id})`,
      })
      .from(bookings)
      .innerJoin(mentorProfiles, eq(mentorProfiles.userId, bookings.mentorId))
      .innerJoin(mentorUser, eq(mentorUser.id, bookings.mentorId))
      .innerJoin(studentUser, eq(studentUser.id, bookings.studentId))
      .where(where)
      .orderBy(...order);
    return rows.map((r) => ({
      id: r.b.id,
      status: r.b.status,
      startAt: r.b.startAt.toISOString(),
      endAt: r.b.endAt.toISOString(),
      goal: r.b.goal,
      mentor: { id: r.b.mentorId, name: r.mentorName ?? 'Mentor', headline: r.headline, isSample: r.isSample },
      student: { id: r.b.studentId, name: r.studentName ?? 'Student' },
      feedbackPublished: r.feedback === true,
      reviewed: r.reviewed === true,
      roomOpensAt: new Date(r.b.startAt.getTime() - ROOM_OPENS_BEFORE_MIN * MIN).toISOString(),
    }));
  }

  private async list(col: typeof bookings.studentId | typeof bookings.mentorId, userId: string, status: BookingListStatus) {
    await this.settleDue(userId);
    return status === 'upcoming'
      ? this.views(and(eq(col, userId), eq(bookings.status, 'confirmed')), [asc(bookings.startAt), asc(bookings.id)])
      : this.views(and(eq(col, userId), eq(bookings.status, 'completed')), [desc(bookings.startAt), desc(bookings.id)]);
  }

  listForStudent(userId: string, status: BookingListStatus) {
    return this.list(bookings.studentId, userId, status);
  }

  listForMentor(mentorId: string, status: BookingListStatus) {
    return this.list(bookings.mentorId, mentorId, status);
  }

  async get(userId: string, bookingId: string): Promise<BookingView> {
    await this.settleDue(userId);
    const [v] = await this.views(
      and(eq(bookings.id, bookingId), or(eq(bookings.studentId, userId), eq(bookings.mentorId, userId))),
      [asc(bookings.id)],
    );
    if (!v) throw notFound();
    return v;
  }

  async create(studentId: string, input: { mentorId: string; start: Date; goal: string }): Promise<BookingView> {
    const { mentorId, start, goal } = input;
    if (studentId === mentorId) throw new AppError(400, 'validation_failed', 'You cannot book your own session');
    const [mentor] = await this.db
      .select({
        name: users.name,
        sessionMinutes: mentorProfiles.sessionMinutes,
        acceptsNew: mentorProfiles.acceptsNew,
      })
      .from(mentorProfiles)
      .innerJoin(users, eq(users.id, mentorProfiles.userId))
      .where(and(eq(mentorProfiles.userId, mentorId), sql`'mentor' = any(${users.roles})`));
    if (!mentor || !mentor.acceptsNew) throw new AppError(404, 'not_found', 'Mentor not found');

    const end = new Date(start.getTime() + mentor.sessionMinutes * MIN);
    const offered = await this.mentors.slotsFor(mentorId, start, end, new Date());
    if (!offered.some((s) => s.start.getTime() === start.getTime())) {
      // A time someone else already holds is "taken"; anything else is simply not offered.
      if (await this.overlaps(this.db, mentorId, start, end)) throw slotTaken();
      throw new AppError(409, 'slot_unavailable', 'That time is not available');
    }

    const id = await this.insertBooking(studentId, mentorId, start, end, goal);

    try {
      await this.tasks.create(studentId, {
        title: `Mentor session with ${mentor.name ?? 'your mentor'}`,
        activityType: 'mentor_session',
        durationMin: mentor.sessionMinutes,
        scheduledStart: start,
        linked: { type: 'mentor_session', id, href: `/mentorship/sessions/${id}` },
      });
    } catch (e) {
      this.logger.error(`Planner task for booking ${id} failed`, e instanceof Error ? e.stack : String(e));
    }
    return this.get(studentId, id);
  }

  private async overlaps(ex: Db, mentorId: string, start: Date, end: Date): Promise<boolean> {
    const rows = await ex
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.mentorId, mentorId),
          inArray(bookings.status, ['confirmed', 'completed']),
          lt(bookings.startAt, end),
          gt(bookings.endAt, start),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Inserts inside a transaction; the unique index (and an overlap check) turn races into slot_taken. */
  private async insertBooking(studentId: string, mentorId: string, start: Date, end: Date, goal: string): Promise<string> {
    const id = newId();
    try {
      await this.db.transaction(async (tx) => {
        // Serialise bookings per mentor so overlapping, different-start slots cannot both pass the check.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${mentorId}))`);
        if (await this.overlaps(tx, mentorId, start, end)) throw slotTaken();
        await tx.insert(bookings).values({ id, studentId, mentorId, startAt: start, endAt: end, goal });
      });
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (isUniqueViolation(e)) throw slotTaken();
      throw e;
    }
    return id;
  }
}
