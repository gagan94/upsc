import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { AdminAffairsService } from './admin-affairs.service';

@Controller('admin/affairs')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'content_editor')
export class AdminAffairsController {
  constructor(private readonly admin: AdminAffairsService) {}

  @Get('queue')
  queue(@Query() q: unknown) {
    return this.admin.queue(parse(z.object({ status: z.enum(['needs_review', 'reports', 'retracted']).default('needs_review') }), q).status);
  }
  @Patch('articles/:id')
  patch(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.admin.patch(u.id, id, body);
  }
  @Post('reports/:id/resolve')
  @HttpCode(200)
  resolve(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.resolveReport(id);
  }
  @Get('ingest-log')
  log(@Query() q: unknown) {
    const p = parse(z.object({ result: z.enum(['created', 'duplicate', 'updated', 'retracted', 'rejected']).optional(), cursor: z.string().max(40).optional() }), q);
    return this.admin.ingestLog(p.result, p.cursor);
  }
}
