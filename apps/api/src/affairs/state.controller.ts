import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { dateISO, parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { HomeWidgetService } from './home-widget';
import { StateService } from './state.service';

const position = z.object({ position: z.number().min(0).max(1) });
const highlight = z.object({ blockId: z.string().max(20), start: z.number().int().min(0), end: z.number().int().min(1), quote: z.string().min(1).max(1500) });
const report = z.object({ kind: z.enum(['mapping', 'error']), message: z.string().trim().min(1).max(500) });

@Controller('affairs/articles/:id')
@UseGuards(AuthGuard)
export class StateController {
  constructor(
    private readonly state: StateService,
    private readonly widget: HomeWidgetService,
  ) {}

  @Get()
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('affairs.read')
  detail(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    return this.state.detail(u.id, id);
  }

  @Get('related')
  related(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    return this.state.related(u.id, id);
  }

  @Post('add-to-planner')
  async addToPlanner(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @Res({ passthrough: true }) res: Response) {
    const p = parse(z.object({ date: dateISO.optional(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional() }), b ?? {});
    const r = await this.widget.addToPlanner(u, id, p);
    res.status(r.duplicate ? 200 : 201);
    return { task: r.task };
  }

  @Post('read')
  @HttpCode(204)
  async read(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const p = b && typeof b === 'object' && 'position' in b ? parse(position, b).position : undefined;
    await this.state.markRead(u.id, id, p);
  }
  @Post('unread')
  @HttpCode(204)
  async unread(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    await this.state.markUnread(u.id, id);
  }
  @Post('bookmark')
  @HttpCode(204)
  async bookmark(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    await this.state.bookmark(u.id, id);
  }
  @Post('unbookmark')
  @HttpCode(204)
  async unbookmark(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    await this.state.unbookmark(u.id, id);
  }
  @Put('position')
  @HttpCode(204)
  async position(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    await this.state.setPosition(u.id, id, parse(position, b).position);
  }

  @Post('highlights')
  async addHighlight(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @Res({ passthrough: true }) res: Response) {
    const r = await this.state.addHighlight(u.id, id, parse(highlight, b));
    res.status(r.created ? 201 : 200);
    return { highlight: r.highlight };
  }
  @Delete('highlights/:highlightId')
  @HttpCode(204)
  async removeHighlight(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Param('highlightId') hid: string) {
    await this.state.removeHighlight(u.id, id, hid);
  }

  @Post('report')
  async report(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const p = parse(report, b);
    return this.state.report(u.id, id, p.kind, p.message);
  }
}
