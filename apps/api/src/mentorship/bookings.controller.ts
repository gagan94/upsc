import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { BookingsService } from './bookings.service';

const createSchema = z.object({
  mentorId: z.string().uuid(),
  start: z.string().datetime({ offset: true }).transform((s) => new Date(s)),
  goal: z.string().trim().min(10).max(300),
});
const listSchema = z.object({ status: z.enum(['upcoming', 'history']).default('upcoming') });

const bookingId = (raw: string): string => {
  const r = z.string().uuid().safeParse(raw);
  if (!r.success) throw new AppError(404, 'not_found', 'Booking not found');
  return r.data;
};

@Controller('bookings')
@UseGuards(AuthGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('mentorship.book')
  async create(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { booking: await this.bookings.create(user.id, parse(createSchema, body)) };
  }

  @Get()
  async list(@CurrentUser() user: UserView, @Query() query: unknown) {
    const { status } = parse(listSchema, query);
    return { bookings: await this.bookings.listForStudent(user.id, status) };
  }

  @Get(':id')
  async one(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { booking: await this.bookings.get(user.id, bookingId(id)) };
  }

  @Get(':id/room')
  async room(@CurrentUser() user: UserView, @Param('id') id: string) {
    return this.bookings.room(user.id, bookingId(id));
  }

  @Post(':id/end')
  @HttpCode(200)
  async end(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { booking: await this.bookings.end(user.id, bookingId(id)) };
  }
}

@Controller('mentor/bookings')
@UseGuards(AuthGuard, RolesGuard)
@Roles('mentor')
export class MentorBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  async list(@CurrentUser() user: UserView, @Query() query: unknown) {
    const { status } = parse(listSchema, query);
    return { bookings: await this.bookings.listForMentor(user.id, status) };
  }

  @Get(':id')
  async one(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { booking: await this.bookings.get(user.id, bookingId(id)) };
  }
}
