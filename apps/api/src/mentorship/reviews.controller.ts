import { Body, Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { ReviewsService } from './reviews.service';

const reviewSchema = z.object({
  stars: z.number().int().min(1).max(5),
  body: z.string().trim().min(1).max(1000),
});

const bookingId = (raw: string): string => {
  const r = z.string().uuid().safeParse(raw);
  if (!r.success) throw new AppError(404, 'not_found', 'Booking not found');
  return r.data;
};

@Controller('bookings')
@UseGuards(AuthGuard)
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post(':id/review')
  @HttpCode(201)
  async create(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    const bid = bookingId(id);
    return { review: await this.reviews.create(user.id, bid, parse(reviewSchema, body)) };
  }
}

@Controller('admin/mentors/reviews')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Delete(':bookingId')
  @HttpCode(204)
  async remove(@CurrentUser() admin: UserView, @Param('bookingId') id: string): Promise<void> {
    await this.reviews.remove(admin.id, bookingId(id));
  }
}
