import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { localDateOf } from '../common/dates';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { availabilityBlocks, availabilityRules, mentorProfiles } from '../db/schema/mentorship';

export interface MentorProfileInput {
  headline: string;
  bio: string;
  expertiseTags: string[];
  languages: string[];
  sessionMinutes: number;
  meetingLink: string | null;
  timezone: string;
  acceptsNew: boolean;
}
export interface RuleInput {
  weekday: number;
  startMinute: number;
  endMinute: number;
}

@Injectable()
export class MentorProfileService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async requireProfile(userId: string) {
    const [p] = await this.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, userId));
    if (!p) throw new AppError(404, 'not_found', 'Mentor profile not found');
    return p;
  }

  private view(p: typeof mentorProfiles.$inferSelect): MentorProfileInput {
    return {
      headline: p.headline,
      bio: p.bio,
      expertiseTags: p.expertiseTags,
      languages: p.languages,
      sessionMinutes: p.sessionMinutes,
      meetingLink: p.meetingLink,
      timezone: p.timezone,
      acceptsNew: p.acceptsNew,
    };
  }

  async getProfile(userId: string) {
    return this.view(await this.requireProfile(userId));
  }

  async saveProfile(userId: string, input: MentorProfileInput) {
    await this.requireProfile(userId);
    const [row] = await this.db
      .update(mentorProfiles)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(mentorProfiles.userId, userId))
      .returning();
    return this.view(row);
  }

  async getAvailability(userId: string) {
    const rules = await this.db
      .select({
        id: availabilityRules.id,
        weekday: availabilityRules.weekday,
        startMinute: availabilityRules.startMinute,
        endMinute: availabilityRules.endMinute,
      })
      .from(availabilityRules)
      .where(eq(availabilityRules.mentorId, userId))
      .orderBy(asc(availabilityRules.weekday), asc(availabilityRules.startMinute));
    const blocks = await this.db
      .select({ id: availabilityBlocks.id, date: availabilityBlocks.blockDate })
      .from(availabilityBlocks)
      .where(eq(availabilityBlocks.mentorId, userId))
      .orderBy(asc(availabilityBlocks.blockDate));
    return { rules, blocks };
  }

  /** Replaces rules and blocks atomically; bookings are never touched. */
  async replaceAvailability(userId: string, rules: RuleInput[], blocks: string[]) {
    const profile = await this.requireProfile(userId);
    const today = localDateOf(new Date(), profile.timezone);
    if (blocks.some((d) => d < today)) {
      throw new AppError(400, 'validation_failed', 'Blocked dates must be today or later');
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(availabilityRules).where(eq(availabilityRules.mentorId, userId));
      await tx.delete(availabilityBlocks).where(eq(availabilityBlocks.mentorId, userId));
      if (rules.length) {
        await tx.insert(availabilityRules).values(rules.map((r) => ({ id: newId(), mentorId: userId, ...r })));
      }
      if (blocks.length) {
        await tx
          .insert(availabilityBlocks)
          .values(blocks.map((blockDate) => ({ id: newId(), mentorId: userId, blockDate })));
      }
    });
    return this.getAvailability(userId);
  }
}
