import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { bookings, feedbackTaskAdds, mentorFeedback, type SuggestedTask } from '../db/schema/mentorship';
import { TasksService, type TaskView } from '../planner/tasks.service';
import { BookingsService } from './bookings.service';

export interface FeedbackView {
  wentWell: string;
  improve: string;
  nextAction: string;
  tasks: (SuggestedTask & { added: boolean })[];
  publishedAt: string;
}

export interface FeedbackInput {
  wentWell: string;
  improve: string;
  nextAction: string;
  tasks: { title: string; dueDate: string | null }[];
}

const notFound = () => new AppError(404, 'not_found', 'Booking not found');
class Rollback extends Error {}

@Injectable()
export class FeedbackService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly bookings: BookingsService,
    private readonly planner: TasksService,
  ) {}

  private async view(bookingId: string): Promise<FeedbackView | null> {
    const [f] = await this.db.select().from(mentorFeedback).where(eq(mentorFeedback.bookingId, bookingId));
    if (!f) return null;
    const adds = await this.db
      .select({ s: feedbackTaskAdds.suggestionId })
      .from(feedbackTaskAdds)
      .where(eq(feedbackTaskAdds.bookingId, bookingId));
    const added = new Set(adds.map((a) => a.s));
    return {
      wentWell: f.wentWell,
      improve: f.improve,
      nextAction: f.nextAction,
      tasks: f.tasks.map((t) => ({ ...t, added: added.has(t.id) })),
      publishedAt: f.publishedAt.toISOString(),
    };
  }

  async publish(mentorId: string, bookingId: string, input: FeedbackInput): Promise<FeedbackView> {
    const b = await this.bookings.get(mentorId, bookingId); // settles; participant-scoped
    if (b.mentor.id !== mentorId) throw notFound();
    if (b.status !== 'completed') throw new AppError(409, 'not_completed', 'The session has not been completed yet');
    const inserted = await this.db
      .insert(mentorFeedback)
      .values({
        bookingId,
        wentWell: input.wentWell,
        improve: input.improve,
        nextAction: input.nextAction,
        tasks: input.tasks.map((t) => ({ id: newId(), title: t.title, dueDate: t.dueDate })),
      })
      .onConflictDoNothing()
      .returning({ id: mentorFeedback.bookingId });
    if (!inserted.length) throw new AppError(409, 'already_published', 'Feedback was already published');
    return (await this.view(bookingId))!;
  }

  async read(user: { id: string; roles: string[] }, bookingId: string): Promise<FeedbackView | null> {
    const [b] = await this.db
      .select({ studentId: bookings.studentId, mentorId: bookings.mentorId })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    if (!b || !(b.studentId === user.id || b.mentorId === user.id || user.roles.includes('admin'))) throw notFound();
    return this.view(bookingId);
  }

  async addTask(studentId: string, bookingId: string, suggestionId: string): Promise<TaskView> {
    const [b] = await this.db
      .select({ studentId: bookings.studentId })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    if (!b || b.studentId !== studentId) throw notFound();
    const [f] = await this.db.select().from(mentorFeedback).where(eq(mentorFeedback.bookingId, bookingId));
    const s = f?.tasks.find((t) => t.id === suggestionId);
    if (!s) throw new AppError(404, 'not_found', 'Suggestion not found');

    const existing = () => this.existingTask(studentId, bookingId, suggestionId);
    const prior = await existing();
    if (prior) return prior;
    try {
      return await this.db.transaction(async (tx) => {
        const [task] = await this.planner.createMany(
          studentId,
          [
            {
              title: s.title,
              activityType: 'other',
              scheduledStart: s.dueDate ? new Date(`${s.dueDate}T03:30:00.000Z`) : null,
              linked: { type: 'mentor_session', id: bookingId, href: `/mentorship/sessions/${bookingId}` },
            },
          ],
          'system',
          tx as unknown as Db,
        );
        const rows = await tx
          .insert(feedbackTaskAdds)
          .values({ bookingId, suggestionId, taskId: task.id })
          .onConflictDoNothing()
          .returning({ id: feedbackTaskAdds.taskId });
        if (!rows.length) throw new Rollback(); // lost the race: discard the task we just made
        return task;
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
      const t = await existing();
      if (!t) throw new AppError(409, 'conflict', 'That task was already added and then removed from the planner');
      return t;
    }
  }

  private async existingTask(userId: string, bookingId: string, suggestionId: string): Promise<TaskView | null> {
    const [a] = await this.db
      .select({ taskId: feedbackTaskAdds.taskId })
      .from(feedbackTaskAdds)
      .where(and(eq(feedbackTaskAdds.bookingId, bookingId), eq(feedbackTaskAdds.suggestionId, suggestionId)));
    if (!a) return null;
    return this.planner.get(userId, a.taskId).catch(() => null);
  }
}
