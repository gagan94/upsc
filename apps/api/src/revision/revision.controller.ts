import { Inject } from '@nestjs/common';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { dateISO, parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { CARD_STATES, CARD_TYPES } from '../db/schema/revision';
import { REVIEW_RATINGS, REVISION_SESSION_SOURCES } from '../db/schema/revision';
import { CARD_SOURCE_TYPES } from '../db/schema/revision';
import { CardsService, MAX_SIDE } from './cards.service';
import { FromSourceService } from './from-source.service';
import { syncMistakeCards } from './mistakes';
import { DB, Db } from '../db/db.module';
import { OverviewService } from './overview.service';
import { SessionsService } from './sessions.service';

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

const sessionSchema = z
  .object({
    source: z.enum(REVISION_SESSION_SOURCES).default('due'),
    size: z.number().int().min(1).max(50).default(10),
    subjectNodeId: uuid.optional(),
    noteIds: z.array(uuid).min(1).max(20).optional(),
    activityId: uuid.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.source === 'subject' && !v.subjectNodeId) ctx.addIssue({ code: 'custom', path: ['subjectNodeId'], message: 'Choose a subject' });
    if (v.source === 'notes' && !v.noteIds) ctx.addIssue({ code: 'custom', path: ['noteIds'], message: 'Choose at least one note' });
    if (v.source === 'lesson' && !v.activityId) ctx.addIssue({ code: 'custom', path: ['activityId'], message: 'Choose a lesson' });
  });
const answerSchema = z.object({
  cardId: uuid,
  rating: z.enum(REVIEW_RATINGS),
  clientSeq: z.number().int().min(0).max(1_000_000),
  timeMs: z.number().int().min(0).max(3_600_000).optional(),
});

const sourceSchema = z.object({
  type: z.enum(CARD_SOURCE_TYPES),
  id: uuid,
  blockId: z
    .string()
    .regex(/^\d{1,5}$/)
    .optional(),
});
const confirmSchema = z.object({
  source: sourceSchema,
  drafts: z
    .array(z.object({ key: z.string().min(1).max(200), front: side.optional(), back: side.optional(), tags: z.array(tag).max(10).optional() }))
    .min(1)
    .max(10),
  startDate: dateISO.optional(),
});

@Controller('revision')
@UseGuards(AuthGuard, EntitlementGuard)
@RequiresEntitlement('revision.basic')
export class RevisionController {
  constructor(
    private readonly cards: CardsService,
    private readonly sessions: SessionsService,
    private readonly overview: OverviewService,
    private readonly fromSource: FromSourceService,
    @Inject(DB) private readonly db: Db,
  ) {}

  // ---- overview, schedule, prefs -----------------------------------------------------------------------------------

  @Get('overview')
  getOverview(@CurrentUser() user: UserView) {
    return this.overview.overview(user.id, user.timezone);
  }

  @Get('schedule')
  getSchedule(@CurrentUser() user: UserView, @Query() query: unknown) {
    const { days } = parse(z.object({ days: z.coerce.number().int().min(1).max(60).default(14) }), query);
    return this.overview.schedule(user.id, user.timezone, days);
  }

  @Get('trends')
  getTrends(@CurrentUser() user: UserView, @Query() query: unknown) {
    const { days } = parse(z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }), query);
    return this.overview.trends(user.id, user.timezone, days);
  }

  @Get('prefs')
  async getPrefs(@CurrentUser() user: UserView) {
    return { prefs: await this.sessions.prefs(user.id) };
  }

  @Put('prefs')
  async putPrefs(@CurrentUser() user: UserView, @Body() body: unknown) {
    const input = parse(
      z
        .object({
          dailyReviewLimit: z.number().int().min(5).max(200).optional(),
          newLimit: z.number().int().min(0).max(50).optional(),
          reminderTime: z
            .string()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .nullable()
            .optional(),
        })
        .strict(),
      body,
    );
    return { prefs: await this.sessions.setPrefs(user.id, input) };
  }

  // ---- sessions ------------------------------------------------------------------------------------------------------

  @Post('sessions')
  async createSession(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { session: await this.sessions.create(user.id, user.timezone, parse(sessionSchema, body)) };
  }

  @Get('sessions/:id')
  async getSession(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { session: await this.sessions.get(user.id, this.id(id)) };
  }

  @Post('sessions/:id/answer')
  @HttpCode(200)
  answer(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    return this.sessions.answer(user.id, user.timezone, this.id(id), parse(answerSchema, body));
  }

  @Post('sessions/:id/undo')
  @HttpCode(200)
  undo(@CurrentUser() user: UserView, @Param('id') id: string) {
    return this.sessions.undo(user.id, this.id(id));
  }

  @Post('sessions/:id/pause')
  @HttpCode(200)
  async pause(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { session: await this.sessions.setStatus(user.id, this.id(id), 'pause') };
  }

  @Post('sessions/:id/resume')
  @HttpCode(200)
  async resume(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { session: await this.sessions.setStatus(user.id, this.id(id), 'resume') };
  }

  @Post('sessions/:id/finish')
  @HttpCode(200)
  async finish(@CurrentUser() user: UserView, @Param('id') id: string) {
    return { session: await this.sessions.setStatus(user.id, this.id(id), 'finish') };
  }

  @Get('sessions/:id/recap')
  recap(@CurrentUser() user: UserView, @Param('id') id: string) {
    return this.sessions.recap(user.id, this.id(id));
  }

  // ---- cards from a source ---------------------------------------------------------------------------------------------

  /** Proposes cards for a note passage, note section, lesson paragraph, question or mistake. Saves nothing. */
  @Post('from-source')
  @HttpCode(200)
  proposals(@CurrentUser() user: UserView, @Body() body: unknown) {
    return this.fromSource.drafts(user.id, parse(sourceSchema, body));
  }

  @Post('cards/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: UserView, @Body() body: unknown) {
    return this.fromSource.confirm(user.id, user.timezone, parse(confirmSchema, body));
  }

  /** Adds a card for every unresolved item in the mistake notebook that has none yet. */
  @Post('mistakes/sync')
  @HttpCode(200)
  async syncMistakes(@CurrentUser() user: UserView) {
    return this.db.transaction((tx) => syncMistakeCards(tx as unknown as Db, user.id));
  }

  // ---- cards ---------------------------------------------------------------------------------------------------------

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

  @Get('cards/:id/source')
  cardSource(@CurrentUser() user: UserView, @Param('id') id: string) {
    return this.fromSource.status(user.id, this.id(id));
  }

  @Post('cards/:id/refresh-source')
  @HttpCode(200)
  async refreshSource(@CurrentUser() user: UserView, @Param('id') id: string, @Body() body: unknown) {
    const { mode } = parse(z.object({ mode: z.enum(['update', 'keep']) }), body);
    await this.fromSource.refresh(user.id, this.id(id), mode);
    return { card: await this.cards.get(user.id, this.id(id)) };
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
