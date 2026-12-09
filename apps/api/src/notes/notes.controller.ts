import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { noteDocSchema } from './doc';
import { NotebooksService } from './notebooks.service';
import { NotesService } from './notes.service';
import { SourcesService } from './sources.service';

const uuid = z.string().uuid();
const tag = z.string().trim().min(1).max(30);
const tags = z.array(tag).max(10);
const title = z.string().trim().min(1).max(200);
const notebookName = z.string().trim().min(1).max(60);

const createSchema = z.object({
  title: title.optional(),
  notebookId: uuid.optional(),
  syllabusNodeId: uuid.nullable().optional(),
  tags: tags.optional(),
  doc: noteDocSchema.optional(),
});
const patchSchema = z.object({
  version: z.number().int().min(1),
  title: title.optional(),
  doc: noteDocSchema.optional(),
  tags: tags.optional(),
  notebookId: uuid.optional(),
  syllabusNodeId: uuid.nullable().optional(),
  pinned: z.boolean().optional(),
});
const fromSourceSchema = z.object({
  sourceType: z.literal('article'),
  sourceId: uuid,
  mode: z.enum(['passage', 'reference']),
  anchor: z.object({ blockId: z.string().max(20), start: z.number().int().min(0), end: z.number().int().min(1) }).optional(),
  quote: z.string().trim().min(1).max(1500).optional(),
  target: z
    .union([
      z.object({ noteId: uuid }),
      z.object({ new: z.object({ title: title.optional(), notebookId: uuid.optional(), tags: tags.optional() }) }),
    ])
    .optional(),
});
const listSchema = z.object({
  notebook: uuid.optional(),
  subject: uuid.optional(),
  tag: tag.optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['updated', 'created', 'title']).optional(),
  deleted: z.enum(['true', 'false']).optional(),
  cursor: z.string().regex(/^\d{1,6}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const bulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('move'), ids: z.array(uuid).min(1).max(50), notebookId: uuid }),
  z.object({ action: z.literal('tag'), ids: z.array(uuid).min(1).max(50), tag }),
  z.object({ action: z.literal('delete'), ids: z.array(uuid).min(1).max(50) }),
]);

const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);
/** A malformed id can never match a row; answer like any other unknown id. */
const id = (raw: string, what: string): string => {
  if (!uuid.safeParse(raw).success) throw notFound(what);
  return raw;
};

@Controller('notebooks')
@UseGuards(AuthGuard)
export class NotebooksController {
  constructor(private readonly books: NotebooksService) {}

  @Get()
  async list(@CurrentUser() user: UserView) {
    return { notebooks: await this.books.list(user.id) };
  }

  @Post()
  async create(@CurrentUser() user: UserView, @Body() body: unknown) {
    const { name } = parse(z.object({ name: notebookName }), body);
    return { notebook: await this.books.create(user.id, name) };
  }

  @Patch(':id')
  async rename(@CurrentUser() user: UserView, @Param('id') nid: string, @Body() body: unknown) {
    const { name } = parse(z.object({ name: notebookName }), body);
    return { notebook: await this.books.rename(user.id, id(nid, 'Notebook'), name) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: UserView, @Param('id') nid: string): Promise<void> {
    await this.books.remove(user.id, id(nid, 'Notebook'));
  }
}

@Controller('notes')
@UseGuards(AuthGuard)
export class NotesController {
  constructor(
    private readonly notes: NotesService,
    private readonly sources: SourcesService,
  ) {}

  @Post()
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('notes.basic')
  async create(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { note: await this.notes.create(user.id, parse(createSchema, body)) };
  }

  @Get()
  async list(@CurrentUser() user: UserView, @Query() query: unknown) {
    const p = parse(listSchema, query);
    const offset = p.cursor ? Number(p.cursor) : 0;
    const { notes, nextOffset } = await this.notes.list(user.id, {
      notebook: p.notebook,
      subject: p.subject,
      tag: p.tag,
      q: p.q || undefined,
      sort: p.sort,
      deleted: p.deleted === 'true',
      offset,
      limit: p.limit,
    });
    return { notes, nextCursor: nextOffset === null ? null : String(nextOffset) };
  }

  // Declared before ':id' so "bulk" is never read as an id.
  @Post('bulk')
  async bulk(@CurrentUser() user: UserView, @Body() body: unknown) {
    const b = parse(bulkSchema, body);
    const action = b.action === 'move' ? ({ type: 'move', notebookId: b.notebookId } as const) : b.action === 'tag' ? ({ type: 'tag', tag: b.tag } as const) : ({ type: 'delete' } as const);
    return { updated: await this.notes.bulk(user.id, b.ids, action) };
  }

  @Post('from-source')
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('notes.basic')
  async fromSource(@CurrentUser() user: UserView, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const r = await this.sources.saveFromSource(user.id, parse(fromSourceSchema, body));
    res.status(r.duplicate ? 200 : 201);
    return r;
  }

  @Post(':id/sources/:sourceId/keep')
  @HttpCode(204)
  async keep(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sourceId') sid: string): Promise<void> {
    await this.sources.keep(user.id, id(nid, 'Note'), id(sid, 'Source'));
  }

  @Get(':id')
  async get(@CurrentUser() user: UserView, @Param('id') nid: string) {
    return { note: await this.sources.withSources(user.id, id(nid, 'Note')) };
  }

  @Patch(':id')
  async patch(@CurrentUser() user: UserView, @Param('id') nid: string, @Body() body: unknown) {
    return { note: await this.notes.update(user.id, id(nid, 'Note'), parse(patchSchema, body)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: UserView, @Param('id') nid: string): Promise<void> {
    await this.notes.remove(user.id, id(nid, 'Note'));
  }

  @Post(':id/restore')
  @HttpCode(200)
  async restore(@CurrentUser() user: UserView, @Param('id') nid: string) {
    return { note: await this.notes.restore(user.id, id(nid, 'Note')) };
  }

  @Delete(':id/permanent')
  @HttpCode(204)
  async permanent(@CurrentUser() user: UserView, @Param('id') nid: string): Promise<void> {
    await this.notes.removePermanently(user.id, id(nid, 'Note'));
  }

  @Post(':id/duplicate')
  async duplicate(@CurrentUser() user: UserView, @Param('id') nid: string) {
    return { note: await this.notes.duplicate(user.id, id(nid, 'Note')) };
  }
}
