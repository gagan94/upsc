import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { dateISO, parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { DigestsService } from './digests.service';

@Controller('affairs/digests')
@UseGuards(AuthGuard)
export class DigestsController {
  constructor(private readonly digests: DigestsService) {}
  @Get()
  list() {
    return this.digests.listPublished();
  }
  @Get(':id')
  view(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    return this.digests.view(u.id, id);
  }
}

@Controller('admin/affairs/digests')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'content_editor')
export class AdminDigestsController {
  constructor(private readonly digests: DigestsService) {}
  @Get()
  list() {
    return this.digests.adminList();
  }
  @Post()
  @HttpCode(200)
  generate(@CurrentUser() u: UserView, @Body() body: unknown) {
    return this.digests.generate(parse(z.object({ weekStart: dateISO }), body).weekStart, u.id);
  }
  @Post(':id/publish')
  @HttpCode(200)
  publish(@CurrentUser() u: UserView, @Param('id', ParseUUIDPipe) id: string) {
    return this.digests.publish(id, u.id);
  }
}
