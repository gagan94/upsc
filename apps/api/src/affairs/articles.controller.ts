import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementGuard } from '../billing/entitlement.guard';
import { RequiresEntitlement } from '../billing/requires-entitlement.decorator';
import { dateISO, parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { ArticlesService } from './articles.service';
import { HomeWidgetService } from './home-widget';

const list = z
  .string()
  .max(300)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(80).regex(/^[A-Za-z0-9_-]+$/)).max(10));

const feedSchema = z.object({
  tab: z.enum(['today', 'saved', 'archive']).default('today'),
  date: dateISO.optional(),
  from: dateISO.optional(),
  to: dateISO.optional(),
  source: list.optional(),
  gs: list.optional(),
  subject: list.optional(),
  exam: list.optional(),
  read: z.enum(['read', 'unread']).optional(),
  sort: z.enum(['newest', 'oldest']).optional(),
  q: z.string().trim().min(2).max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).default(20),
});

@Controller('affairs/articles')
@UseGuards(AuthGuard, EntitlementGuard)
@RequiresEntitlement('affairs.read')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(@CurrentUser() user: UserView, @Query() query: unknown) {
    return this.articles.list(user.id, parse(feedSchema, query));
  }
}

@Controller('affairs/home')
@UseGuards(AuthGuard, EntitlementGuard)
@RequiresEntitlement('affairs.read')
export class AffairsHomeController {
  constructor(private readonly widget: HomeWidgetService) {}

  @Get()
  home(@CurrentUser() user: UserView) {
    return this.widget.home(user);
  }
}
