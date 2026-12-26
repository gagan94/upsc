import { Controller, Delete, Get, HttpCode, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { SearchService } from './search.service';

const querySchema = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(100),
  type: z.enum(['all', 'notes', 'lessons', 'questions']).default('all'),
  subject: z.string().uuid().optional(),
  topic: z.string().uuid().optional(),
  cursor: z
    .string()
    .regex(/^\d{1,6}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

@Controller('search')
@UseGuards(AuthGuard)
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  async run(@CurrentUser() user: UserView, @Query() query: unknown) {
    const p = parse(querySchema, query);
    const { nextOffset, ...rest } = await this.search.search(user.id, p.q, p.type, p.limit, p.cursor ? Number(p.cursor) : 0, {
      subject: p.subject,
      topic: p.topic,
    });
    return { ...rest, nextCursor: nextOffset === null ? null : String(nextOffset) };
  }

  @Get('recent')
  async recent(@CurrentUser() user: UserView) {
    return { recent: await this.search.recent(user.id) };
  }

  @Delete('recent')
  @HttpCode(204)
  async clear(@CurrentUser() user: UserView): Promise<void> {
    await this.search.clearRecent(user.id);
  }
}
