import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser } from '../identity/decorators';
import type { UserView } from '../identity/users.service';
import { LearnService } from './learn.service';

const id = z.string().uuid();
const progressSchema = z.object({ section: z.number().int().min(0).max(500) });

@Controller('learn')
@UseGuards(AuthGuard)
export class LearnController {
  constructor(private readonly learn: LearnService) {}

  @Get('progress')
  progress(@CurrentUser() user: UserView) {
    return this.learn.summary(user.id);
  }

  @Put('lessons/:id/progress')
  async read(@CurrentUser() user: UserView, @Param('id') lessonId: string, @Body() body: unknown) {
    return { progress: await this.learn.read(user.id, parse(id, lessonId), parse(progressSchema, body).section) };
  }

  @Post('lessons/:id/complete')
  async complete(@CurrentUser() user: UserView, @Param('id') lessonId: string) {
    return { progress: await this.learn.complete(user.id, parse(id, lessonId)) };
  }

  @Get('modules/:id/recap')
  recap(@CurrentUser() user: UserView, @Param('id') moduleId: string) {
    return this.learn.recap(user.id, parse(id, moduleId), user.timezone);
  }
}
