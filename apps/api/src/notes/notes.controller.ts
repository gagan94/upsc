import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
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
import { SectionsService } from './sections.service';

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
// Strict: a client still sending `doc` here must be told, not silently ignored (bodies live in sections now).
const patchSchema = z
  .object({
    version: z.number().int().min(1),
    title: title.optional(),
    tags: tags.optional(),
    notebookId: uuid.optional(),
    syllabusNodeId: uuid.nullable().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();
const sectionTitle = z.string().trim().min(1).max(120);
const newSectionSchema = z.object({
  title: sectionTitle.optional(),
  syllabusNodeId: uuid.nullable().optional(),
  afterSectionId: uuid.optional(),
});
const sectionPatchSchema = z
  .object({
    version: z.number().int().min(1),
    title: sectionTitle.optional(),
    doc: noteDocSchema.optional(),
    syllabusNodeId: uuid.nullable().optional(),
  })
  .strict();
const listSchema = z.object({
  notebook: uuid.optional(),
  subject: uuid.optional(),
  topic: uuid.optional(),
  tag: tag.optional(),
  hasSources: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['updated', 'created', 'title']).optional(),
  deleted: z.enum(['true', 'false']).optional(),
  cursor: z
    .string()
    .regex(/^\d{1,6}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const bulkSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('move'),
    ids: z.array(uuid).min(1).max(50),
    notebookId: uuid,
  }),
  z.object({
    action: z.literal('tag'),
    ids: z.array(uuid).min(1).max(50),
    tag,
  }),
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
    return {
      notebook: await this.books.rename(user.id, id(nid, 'Notebook'), name),
    };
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
    private readonly sections: SectionsService,
  ) {}

  @Post()
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('notes.basic')
  async create(@CurrentUser() user: UserView, @Body() body: unknown) {
    return {
      note: await this.notes.create(user.id, parse(createSchema, body)),
    };
  }

  @Get()
  async list(@CurrentUser() user: UserView, @Query() query: unknown) {
    const p = parse(listSchema, query);
    const offset = p.cursor ? Number(p.cursor) : 0;
    const { notes, nextOffset } = await this.notes.list(user.id, {
      notebook: p.notebook,
      subject: p.subject,
      topic: p.topic,
      tag: p.tag,
      hasSources: p.hasSources === 'true',
      q: p.q || undefined,
      sort: p.sort,
      deleted: p.deleted === 'true',
      offset,
      limit: p.limit,
    });
    return {
      notes,
      nextCursor: nextOffset === null ? null : String(nextOffset),
    };
  }

  // Declared before ':id' so "topics" and "bulk" are never read as an id.
  @Get('topics')
  async topics(@Query() query: unknown) {
    const p = parse(z.object({ q: z.string().trim().max(100).optional(), subject: uuid.optional() }), query);
    return { topics: await this.notes.topics(p.q, p.subject) };
  }

  @Post('bulk')
  async bulk(@CurrentUser() user: UserView, @Body() body: unknown) {
    const b = parse(bulkSchema, body);
    const action =
      b.action === 'move'
        ? ({ type: 'move', notebookId: b.notebookId } as const)
        : b.action === 'tag'
          ? ({ type: 'tag', tag: b.tag } as const)
          : ({ type: 'delete' } as const);
    return { updated: await this.notes.bulk(user.id, b.ids, action) };
  }

  @Get(':id')
  async get(@CurrentUser() user: UserView, @Param('id') nid: string) {
    return { note: await this.notes.get(user.id, id(nid, 'Note')) };
  }

  @Patch(':id')
  async patch(@CurrentUser() user: UserView, @Param('id') nid: string, @Body() body: unknown) {
    return {
      note: await this.notes.update(user.id, id(nid, 'Note'), parse(patchSchema, body)),
    };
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

  @Post(':id/sections')
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('notes.basic')
  async addSection(@CurrentUser() user: UserView, @Param('id') nid: string, @Body() body: unknown) {
    return {
      section: await this.sections.add(user.id, id(nid, 'Note'), parse(newSectionSchema, body)),
    };
  }

  // Declared before ':sectionId' so "order" is never read as a section id.
  @Patch(':id/sections/order')
  async reorderSections(@CurrentUser() user: UserView, @Param('id') nid: string, @Body() body: unknown) {
    const { order } = parse(z.object({ order: z.array(uuid).min(1).max(50) }), body);
    return { sections: await this.sections.reorder(user.id, id(nid, 'Note'), order) };
  }

  @Patch(':id/sections/:sectionId')
  async patchSection(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sectionId') sid: string, @Body() body: unknown) {
    return {
      section: await this.sections.update(user.id, id(nid, 'Note'), id(sid, 'Section'), parse(sectionPatchSchema, body)),
    };
  }

  @Delete(':id/sections/:sectionId')
  @HttpCode(204)
  async removeSection(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sectionId') sid: string): Promise<void> {
    await this.sections.remove(user.id, id(nid, 'Note'), id(sid, 'Section'));
  }

  @Post(':id/sections/:sectionId/restore')
  @HttpCode(200)
  async restoreSection(@CurrentUser() user: UserView, @Param('id') nid: string, @Param('sectionId') sid: string) {
    return {
      section: await this.sections.restore(user.id, id(nid, 'Note'), id(sid, 'Section')),
    };
  }
}
