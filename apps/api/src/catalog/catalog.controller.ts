import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/validation';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { AuthGuard } from '../identity/auth.guard';
import { CatalogService } from './catalog.service';

@Controller('learn')
@UseGuards(AuthGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('subjects')
  async subjects() {
    return { subjects: await this.catalog.listSubjects() };
  }

  @Get('subjects/:slug')
  async subject(@CurrentUser() user: UserView, @Param('slug') slug: string) {
    return this.catalog.subjectDetail(parse(z.string().regex(/^[a-z0-9-]{1,80}$/), slug), user.id);
  }

  @Get('lessons/:id')
  async lesson(@CurrentUser() user: UserView, @Param('id') id: string) {
    return this.catalog.lessonDetail(parse(z.string().uuid(), id), user.id);
  }
}
