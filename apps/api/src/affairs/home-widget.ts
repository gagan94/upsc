import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { dayRange, localDateOf } from '../common/dates';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { articles, preparationProfiles, syllabusNodes, tasks } from '../db/schema';
import type { UserView } from '../identity/users.service';
import { TasksService } from '../planner/tasks.service';
import { ArticleCard, ArticlesService } from './articles.service';

const TOP = 3;

@Injectable()
export class HomeWidgetService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly feed: ArticlesService,
    private readonly tasks: TasksService,
  ) {}

  async home(user: UserView) {
    const r = await this.feed.list(user.id, { tab: 'today', read: 'unread', limit: 50 });
    const [profile] = await this.db.select({ focus: preparationProfiles.focus }).from(preparationProfiles).where(eq(preparationProfiles.userId, user.id));
    const focus = (((profile?.focus ?? {}) as { subjects?: string[] }).subjects ?? []).map((s) => s.toLowerCase());
    const subjectIds = [...new Set(r.articles.flatMap((a) => a.subjects.map((s) => s.id)))];
    const nodes = subjectIds.length ? await this.db.select({ id: syllabusNodes.id, slug: syllabusNodes.slug }).from(syllabusNodes).where(inArray(syllabusNodes.id, subjectIds)) : [];
    const slugOf = new Map(nodes.map((n) => [n.id, n.slug]));
    const overlaps = (a: ArticleCard) => a.subjects.some((s) => focus.some((f) => (slugOf.get(s.id) ?? '').includes(f)));
    const ranked = [...r.articles]
      .map((a) => ({ a, o: overlaps(a) ? 1 : 0 }))
      .sort((x, y) => y.a.examUse.length - x.a.examUse.length || y.o - x.o || (x.a.publishedAt < y.a.publishedAt ? 1 : -1))
      .slice(0, TOP);
    return { articles: ranked.map((x) => x.a), date: r.date, fellBack: r.fellBack, pickedForFocus: ranked.some((x) => x.o === 1) };
  }

  async addToPlanner(user: UserView, articleId: string, input: { date?: string; time?: string }) {
    const [a] = await this.db.select().from(articles).where(eq(articles.id, articleId));
    if (!a || a.status === 'retracted') throw new AppError(404, 'not_found', 'Article not found');
    const tz = user.timezone;
    const date = input.date ?? localDateOf(new Date(), tz);
    const range = dayRange(date, tz);
    const scheduledStart = input.time ? new Date(range.start.getTime() + (Number(input.time.slice(0, 2)) * 60 + Number(input.time.slice(3, 5))) * 60000) : null;
    const same = and(
      eq(tasks.userId, user.id),
      isNull(tasks.deletedAt),
      sql`${tasks.linked}->>'type' = 'article'`,
      sql`${tasks.linked}->>'id' = ${articleId}`,
      scheduledStart ? sql`${tasks.scheduledStart} >= ${range.start} and ${tasks.scheduledStart} < ${range.end}` : isNull(tasks.scheduledStart),
    );
    const [existing] = await this.db.select({ id: tasks.id }).from(tasks).where(same).limit(1);
    if (existing) {
      return { task: await this.tasks.get(user.id, existing.id), duplicate: true };
    }
    const task = await this.tasks.create(user.id, {
      title: `Read: ${a.title}`.slice(0, 120),
      activityType: 'current_affairs',
      durationMin: Math.min(a.readMinutes + 5, 60),
      scheduledStart,
      linked: { type: 'article', id: a.id, href: `/current-affairs/${a.id}` },
    });
    return { task, duplicate: false };
  }
}
