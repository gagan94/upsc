import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { dateISO, parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { CARD_STATES, CARD_TYPES } from '../db/schema/revision';
import { CardsService, MAX_SIDE } from './cards.service';

const uuid = z.string().uuid();
const side = z.string().trim().min(1).max(MAX_SIDE);
const tag = z.string().trim().min(1).max(30);
const cardType = z.enum(CARD_TYPES);

const createSchema = z.object({
  type: cardType.exclude(['mistake']).default('qa'),
  front: side,
  back: side,
  tags: z.array(tag).max(10).optional(),
  subjectNodeId: uuid.nullable().optional(),
  topicNodeId: uuid.nullable().optional(),
  startDate: dateISO.optional(),
});
const patchSchema = z
  .object({
    front: side.optional(),
    back: side.optional(),
    tags: z.array(tag).max(10).optional(),
    type: cardType.optional(),
    subjectNodeId: uuid.nullable().optional(),
    topicNodeId: uuid.nullable().optional(),
  })
  .strict();
const listSchema = z.object({
  state: z.enum(['active', ...CARD_STATES]).optional(),
  due: z.enum(['today', 'overdue', 'upcoming']).optional(),
  type: cardType.optional(),
  subject: uuid.optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const bulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['suspend', 'unsuspend', 'archive', 'unarchive', 'delete']), ids: z.array(uuid).min(1).max(100) }),
  z.object({ action: z.literal('tag'), ids: z.array(uuid).min(1).max(100), tag }),
  z.object({ action: z.literal('reschedule'), ids: z.array(uuid).min(1).max(100), date: dateISO }),
]);

@Controller('revision')
@UseGuards(AuthGuard, EntitlementGuard)
@RequiresEntitlement('revision.basic')
export class RevisionController {
  constructor(private readonly cards: CardsService) {}

  // ---- cards ---------------------------------------------------------------------------------------------------

  @Get('cards')
  list(@CurrentUser() user: UserView, @Query() query: unknown) {
    return this.cards.list(user.id, user.timezone, parse(listSchema, query));
  }

  @Post('cards')
  async create(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { card: await this.cards.create(user.id, user.timezone, parse(createSchema, body)) };
  }

  @Post('cards/bulk')
  @HttpCode(200)
  bulk(@CurrentUser() user: UserView, @Body() body: unknown) {
    return this.cards.bulk(user.id, user.timezone, parse(bulkSchema, body));
  }

  @Get('cards/:id')
  async one(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { card: await this.cards.get(user.id, this.id(id)) };
  }

  @Patch('cards/:id')
  async patch(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    return { card: await this.cards.update(user.id, this.id(id), parse(patchSchema, body)) };
  }

  @Delete('cards/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: UserView, @Param('id') id: string) {
    await this.cards.remove(user.id, this.id(id));
  }

  @Post('cards/:id/suspend')
  @HttpCode(200)
  async suspend(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { card: await this.cards.setState(user.id, this.id(id), 'suspend') };
  }

  @Post('cards/:id/unsuspend')
  @HttpCode(200)
  async unsuspend(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { card: await this.cards.setState(user.id, this.id(id), 'unsuspend') };
  }

  @Post('cards/:id/archive')
  @HttpCode(200)
  async archive(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { card: await this.cards.setState(user.id, this.id(id), 'archive') };
  }

  @Post('cards/:id/unarchive')
  @HttpCode(200)
  async unarchive(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { card: await this.cards.setState(user.id, this.id(id), 'unarchive') };
  }

  @Post('cards/:id/reschedule')
  @HttpCode(200)
  async reschedule(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    const { date } = parse(z.object({ date: dateISO }), body);
    return { card: await this.cards.reschedule(user.id, user.timezone, this.id(id), date) };
  }

  /** A malformed id is the same 404 as an unknown one. */
  private id(raw: string): string {
    return uuid.safeParse(raw).success ? raw : '00000000-0000-0000-0000-000000000000';
  }
}
