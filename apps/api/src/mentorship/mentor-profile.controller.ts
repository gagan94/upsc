import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/validation';
import { AuthGuard } from '../identity/auth.guard';
import { CurrentUser, Roles } from '../identity/decorators';
import { RolesGuard } from '../identity/roles.guard';
import type { UserView } from '../identity/users.service';
import { MentorProfileService } from './mentor-profile.service';

const tag = z.string().trim().min(1).max(60);
const validTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const profileSchema = z.object({
  headline: z.string().trim().min(5).max(120),
  bio: z.string().trim().min(20).max(1000),
  expertiseTags: z.array(tag).min(1).max(20),
  languages: z.array(tag).min(1).max(10),
  sessionMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
  meetingLink: z
    .string()
    .trim()
    .max(300)
    .regex(/^https:\/\/\S+$/, 'Meeting link must be an https:// URL')
    .nullable(),
  timezone: z.string().refine(validTimezone, 'Unknown timezone'),
  acceptsNew: z.boolean(),
});

const minute = z.number().int().min(0).max(1440).refine((n) => n % 15 === 0, 'Must be a multiple of 15');
const ruleSchema = z
  .object({ weekday: z.number().int().min(0).max(6), startMinute: minute, endMinute: minute })
  .refine((r) => r.startMinute < r.endMinute, 'Start must be before end');
const availabilitySchema = z
  .object({
    rules: z.array(ruleSchema).max(20),
    blocks: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60),
  })
  .superRefine((v, ctx) => {
    const sorted = [...v.rules].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
    for (let i = 1; i < sorted.length; i++) {
      const p = sorted[i - 1];
      const c = sorted[i];
      if (p.weekday === c.weekday && c.startMinute < p.endMinute) {
        ctx.addIssue({ code: 'custom', path: ['rules'], message: 'Rules must not overlap within a weekday' });
        return;
      }
    }
  })
  .transform((v) => ({
    rules: v.rules,
    blocks: [...new Set(v.blocks)].filter((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`))),
  }));

@Controller('mentor')
@UseGuards(AuthGuard, RolesGuard)
@Roles('mentor')
export class MentorProfileController {
  constructor(private readonly profiles: MentorProfileService) {}

  @Get('profile')
  async getProfile(@CurrentUser() user: UserView) {
    return { profile: await this.profiles.getProfile(user.id) };
  }

  @Put('profile')
  async putProfile(@CurrentUser() user: UserView, @Body() body: unknown) {
    return { profile: await this.profiles.saveProfile(user.id, parse(profileSchema, body)) };
  }

  @Get('availability')
  async getAvailability(@CurrentUser() user: UserView) {
    return this.profiles.getAvailability(user.id);
  }

  @Put('availability')
  async putAvailability(@CurrentUser() user: UserView, @Body() body: unknown) {
    const { rules, blocks } = parse(availabilitySchema, body);
    return this.profiles.replaceAvailability(user.id, rules, blocks);
  }
}
