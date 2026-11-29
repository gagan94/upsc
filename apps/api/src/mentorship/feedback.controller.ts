import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { FeedbackService } from './feedback.service';

const realDate = (s: string): boolean => {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const publishSchema = z.object({
  wentWell: z.string().trim().min(1).max(2000),
  improve: z.string().trim().min(1).max(2000),
  nextAction: z.string().trim().min(1).max(1000),
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .refine(realDate, 'Not a real date')
          .nullish()
          .transform((v) => v ?? null),
      }),
    )
    .max(8)
    .default([]),
});

const bookingId = (raw: string): string => {
  const r = z.string().uuid().safeParse(raw);
  if (!r.success) throw new AppError(404, 'not_found', 'Booking not found');
  return r.data;
};

@Controller('mentor/bookings')
@UseGuards(AuthGuard, RolesGuard)
@Roles('mentor')
export class MentorFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post(':id/feedback')
  @HttpCode(201)
  async publish(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    const bid = bookingId(id);
    return { feedback: await this.feedback.publish(user.id, bid, parse(publishSchema, body)) };
  }
}

@Controller('bookings')
@UseGuards(AuthGuard)
export class BookingFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get(':id/feedback')
  async read(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { feedback: await this.feedback.read(user, bookingId(id)) };
  }

  @Post(':id/feedback/tasks/:suggestionId/add')
  @HttpCode(200)
  async add(@CurrentUser() user: UserView, @Param('id') id: string, @Param('suggestionId') suggestionId: string) {
    return { task: await this.feedback.addTask(user.id, bookingId(id), suggestionId) };
  }
}
