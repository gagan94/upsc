import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { AppError } from '../common/errors';
import { parse } from '../common/validation';
import { APPLICATION_STATUSES } from '../db/schema/mentorship';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { ApplicationsService } from './applications.service';

const tag = z.string().trim().min(1).max(60);
/** Drafts may be partial; the completeness rules are enforced on submit. */
const draftSchema = z.object({
  fullName: z.string().trim().max(120).optional(),
  headline: z.string().trim().max(120).optional(),
  background: z.string().trim().max(2000).optional(),
  expertiseTags: z.array(tag).max(20).optional(),
  languages: z.array(tag).max(10).optional(),
  bio: z.string().trim().max(1000).optional(),
  credentials: z
    .array(z.object({ label: z.string().trim().min(1).max(120), link: z.string().trim().max(500) }))
    .max(5)
    .optional(),
});
const listSchema = z.object({ status: z.enum(APPLICATION_STATUSES).optional() });
const rejectSchema = z.object({ reason: z.string().trim().min(1).max(500) });

const appId = (raw: string): string => {
  const r = z.string().uuid().safeParse(raw);
  if (!r.success) throw new AppError(404, 'not_found', 'Application not found');
  return r.data;
};

@Controller('mentor/application')
@UseGuards(AuthGuard)
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get()
  async mine(@CurrentUser() user: UserView) {
    return { application: await this.applications.getMine(user.id) };
  }

  @Put()
  async save(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { application: await this.applications.saveDraft(user.id, parse(draftSchema, body)) };
  }

  @Post('submit')
  @HttpCode(200)
  @UseGuards(EntitlementGuard)
  @RequiresEntitlement('mentor.apply')
  async submit(@CurrentUser() user: UserView) {
    return { application: await this.applications.submit(user.id) };
  }
}

@Controller('admin/mentors/applications')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class AdminApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get()
  async list(@Query() query: unknown) {
    const { status } = parse(listSchema, query);
    return { applications: await this.applications.listForAdmin(status) };
  }

  @Post(':id/approve')
  @HttpCode(200)
  async approve(@CurrentUser() admin: UserView, @Param('id') id: string) {
    await this.applications.approve(admin.id, appId(id));
    return { ok: true };
  }

  @Post(':id/reject')
  @HttpCode(200)
  async reject(@CurrentUser() admin: UserView, @Param('id') id: string, @Body() body: unknown) {
    const { reason } = parse(rejectSchema, body);
    await this.applications.reject(admin.id, appId(id), reason);
    return { ok: true };
  }
}
