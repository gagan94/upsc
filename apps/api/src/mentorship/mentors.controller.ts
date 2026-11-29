import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { decodeCursor, parseLimit } from '../common/cursor';
import { AppError } from '../common/errors';
import { addDaysISO, dayRange } from '../common/dates';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { MENTOR_TIMEZONE, MentorsService } from './mentors.service';

const MAX_RANGE_DAYS = 14;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), 'Invalid date');
const rangeSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.to >= r.from, { message: '`to` must not be before `from`' })
  .refine((r) => !isoDate.safeParse(r.from).success || r.to <= addDaysISO(r.from, MAX_RANGE_DAYS - 1), { message: 'Range must be at most 14 days' });
const idSchema = z.string().uuid();

@Controller('mentors')
@UseGuards(AuthGuard)
export class MentorsController {
  constructor(private readonly mentors: MentorsService) {}

  @Get()
  async list(
    @Query('q') q?: string,
    @Query('expertise') expertise?: string,
    @Query('language') language?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const s = (v?: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : undefined);
    return this.mentors.list(
      { q: s(q), expertise: s(expertise), language: s(language) },
      cursor ? decodeCursor(cursor) : null,
      Math.min(parseLimit(limit), 20) || 20,
    );
  }

  @Get(':id')
  async profile(@Param('id') id: string) {
    return { mentor: await this.mentors.profile(this.id(id)) };
  }

  @Get(':id/slots')
  async slots(@Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    const mentorId = this.id(id);
    const range = parse(rangeSchema, { from, to });
    await this.mentors.profile(mentorId); // 404 for unknown or non-mentor ids
    const slots = await this.mentors.slotsFor(
      mentorId,
      dayRange(range.from, MENTOR_TIMEZONE).start,
      dayRange(range.to, MENTOR_TIMEZONE).end,
      new Date(),
    );
    return {
      slots: slots.map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString() })),
      timezone: MENTOR_TIMEZONE,
    };
  }

  private id(raw: string): string {
    const r = idSchema.safeParse(raw);
    if (!r.success) {
      // Malformed ids can never match a mentor.
      throw new AppError(404, 'not_found', 'Mentor not found');
    }
    return r.data;
  }
}
