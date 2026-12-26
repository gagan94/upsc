import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { SourcesService } from './sources.service';

const uuid = z.string().uuid();
const fromSourceSchema = z.object({
  source: z.object({
    type: z.literal('lesson'),
    activityId: uuid,
    blockId: z.string().regex(/^\d{1,5}$/),
    start: z.number().int().min(0).max(1_000_000),
    end: z.number().int().min(0).max(1_000_000),
    quote: z.string().min(1).max(20_000),
  }),
  target: z.union([
    z.object({ noteId: uuid }).strict(),
    z.object({ newNote: z.object({ title: z.string().trim().max(200), notebookId: uuid.optional() }) }).strict(),
  ]),
  section: z.union([z.object({ sectionId: uuid }).strict(), z.object({ newSection: z.object({ title: z.string().trim().max(120) }) }).strict()]),
  comment: z.string().trim().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});
const targetsSchema = z.object({ sourceType: z.literal('lesson'), sourceId: uuid, q: z.string().trim().max(100).optional() });
const resolveSchema = z.object({ action: z.enum(['update', 'keep']) });

const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);
const id = (raw: string, what: string): string => {
  if (!uuid.safeParse(raw).success) throw notFound(what);
  return raw;
};

/** Registered before NotesController so `save-targets` and `from-source` are never read as a note id. */
@Controller('notes')
@UseGuards(AuthGuard)
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  @Get('save-targets')
  async targets(@CurrentUser() user: UserView, @Query() query: unknown) {
    const p = parse(targetsSchema, query);
    return this.sources.saveTargets(user.id, p.sourceId, p.q);
  }

  @Post('from-source')
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('notes.basic')
  async fromSource(@CurrentUser() user: UserView, @Body() body: unknown) {
    return this.sources.fromSource(user.id, parse(fromSourceSchema, body));
  }

  @Get(':id/sources')
  async list(@CurrentUser() user: UserView, @Param('id') nid: string) {
    return { sources: await this.sources.list(user.id, id(nid, 'Note')) };
  }

  @Post(':id/sources/:sid/check')
  @HttpCode(200)
  async check(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sid') sid: string) {
    return this.sources.check(user.id, id(nid, 'Note'), id(sid, 'Saved excerpt'));
  }

  @Post(':id/sources/:sid/resolve')
  @HttpCode(200)
  async resolve(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sid') sid: string, @Body() body: unknown) {
    const { action } = parse(resolveSchema, body);
    return { source: await this.sources.resolve(user.id, id(nid, 'Note'), id(sid, 'Saved excerpt'), action) };
  }

  @Delete(':id/sources/:sid')
  @HttpCode(204)
  async remove(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sid') sid: string): Promise<void> {
    await this.sources.remove(user.id, id(nid, 'Note'), id(sid, 'Saved excerpt'));
  }
}
