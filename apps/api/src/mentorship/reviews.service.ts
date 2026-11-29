import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { mentorReviews } from '../db/schema/mentorship';
import { BookingsService } from './bookings.service';

export interface ReviewView {
  stars: number;
  body: string;
  createdAt: string;
}

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly bookings: BookingsService,
  ) {}

  async create(studentId: string, bookingId: string, input: { stars: number; body: string }): Promise<ReviewView> {
    const b = await this.bookings.get(studentId, bookingId); // settles; participant-scoped
    if (b.student.id !== studentId) throw new AppError(404, 'not_found', 'Booking not found');
    if (b.status !== 'completed') throw new AppError(409, 'not_completed', 'The session has not been completed yet');
    const [row] = await this.db
      .insert(mentorReviews)
      .values({ bookingId, studentId, mentorId: b.mentor.id, stars: input.stars, body: input.body })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new AppError(409, 'already_reviewed', 'You already reviewed this session');
    return { stars: row.stars, body: row.body, createdAt: row.createdAt.toISOString() };
  }

  /** Idempotent: an already-removed review keeps its original removal audit. */
  async remove(adminId: string, bookingId: string): Promise<void> {
    const [r] = await this.db.select({ s: mentorReviews.status }).from(mentorReviews).where(eq(mentorReviews.bookingId, bookingId));
    if (!r) throw new AppError(404, 'not_found', 'Review not found');
    await this.db
      .update(mentorReviews)
      .set({ status: 'removed', removedBy: adminId, removedAt: new Date() })
      .where(and(eq(mentorReviews.bookingId, bookingId), eq(mentorReviews.status, 'visible')));
  }
}
