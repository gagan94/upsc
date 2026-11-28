import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { users } from '../db/schema';
import {
  APPLICATION_STATUSES,
  type ApplicationPayload,
  mentorApplications,
  mentorProfiles,
} from '../db/schema/mentorship';

export interface ApplicationView {
  id: string;
  status: (typeof APPLICATION_STATUSES)[number];
  payload: Partial<ApplicationPayload>;
  reviewNotes: string | null;
  submittedAt: string | null;
}

export interface AdminApplicationView extends ApplicationView {
  userId: string;
  applicantName: string;
  applicantEmail: string;
}

type Row = typeof mentorApplications.$inferSelect;

const tag = z.string().trim().min(1).max(60);
/** Rules a payload must meet before it can be submitted. */
export const completePayloadSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  headline: z.string().trim().min(5).max(120),
  background: z.string().trim().min(20).max(2000),
  expertiseTags: z.array(tag).min(1).max(20),
  languages: z.array(tag).min(1).max(10),
  bio: z.string().trim().min(20).max(1000),
  credentials: z
    .array(z.object({ label: z.string().trim().min(1).max(120), link: z.string().trim().max(500) }))
    .max(5)
    .default([]),
});

const view = (r: Row): ApplicationView => ({
  id: r.id,
  status: r.status,
  payload: r.payload,
  reviewNotes: r.reviewNotes,
  submittedAt: r.submittedAt?.toISOString() ?? null,
});

const notFound = () => new AppError(404, 'not_found', 'Application not found');
const invalidState = (msg: string) => new AppError(409, 'invalid_state', msg);

@Injectable()
export class ApplicationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async latest(userId: string, ex: Db = this.db): Promise<Row | undefined> {
    const [row] = await ex
      .select()
      .from(mentorApplications)
      .where(eq(mentorApplications.userId, userId))
      .orderBy(desc(mentorApplications.createdAt), desc(mentorApplications.id))
      .limit(1);
    return row;
  }

  async getMine(userId: string): Promise<ApplicationView | null> {
    const row = await this.latest(userId);
    return row ? view(row) : null;
  }

  async saveDraft(userId: string, patch: Partial<ApplicationPayload>): Promise<ApplicationView> {
    const [u] = await this.db.select({ roles: users.roles }).from(users).where(eq(users.id, userId));
    if (u?.roles.includes('mentor')) throw new AppError(409, 'already_mentor', 'You are already a mentor');
    const row = await this.latest(userId);
    if (row?.status === 'submitted') throw invalidState('Your application is under review');
    if (row?.status === 'approved') throw new AppError(409, 'already_mentor', 'You are already a mentor');
    if (row?.status === 'draft') {
      const [updated] = await this.db
        .update(mentorApplications)
        .set({ payload: { ...row.payload, ...patch }, updatedAt: new Date() })
        .where(and(eq(mentorApplications.id, row.id), eq(mentorApplications.status, 'draft')))
        .returning();
      if (!updated) throw invalidState('Your application is under review');
      return view(updated);
    }
    // none yet, or the last one was rejected: start a fresh draft seeded from the old payload
    const base = row?.payload ?? {};
    const [created] = await this.db
      .insert(mentorApplications)
      .values({ id: newId(), userId, payload: { ...base, ...patch } as ApplicationPayload })
      .returning();
    return view(created);
  }

  async submit(userId: string): Promise<ApplicationView> {
    const row = await this.latest(userId);
    if (!row || row.status !== 'draft') throw invalidState('There is no draft application to submit');
    const parsed = completePayloadSchema.safeParse(row.payload);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const path = first?.path.length ? `${first.path.join('.')}: ` : '';
      throw new AppError(400, 'validation_failed', `${path}${first?.message ?? 'Invalid application'}`, {
        issues: parsed.error.issues,
      });
    }
    const [updated] = await this.db
      .update(mentorApplications)
      .set({ payload: parsed.data, status: 'submitted', submittedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(mentorApplications.id, row.id), eq(mentorApplications.status, 'draft')))
      .returning();
    if (!updated) throw invalidState('Your application is already submitted');
    return view(updated);
  }

  async listForAdmin(status?: ApplicationView['status']): Promise<AdminApplicationView[]> {
    const rows = await this.db
      .select({ a: mentorApplications, name: users.name, email: users.email })
      .from(mentorApplications)
      .innerJoin(users, eq(users.id, mentorApplications.userId))
      .where(status ? eq(mentorApplications.status, status) : undefined)
      .orderBy(desc(mentorApplications.submittedAt), desc(mentorApplications.id));
    return rows.map((r) => ({ ...view(r.a), userId: r.a.userId, applicantName: r.name, applicantEmail: r.email }));
  }

  async approve(adminId: string, applicationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(mentorApplications)
        .where(eq(mentorApplications.id, applicationId))
        .for('update');
      if (!row) throw notFound();
      if (row.status === 'approved') return;
      if (row.status !== 'submitted') throw invalidState('Only submitted applications can be approved');
      const now = new Date();
      await tx
        .update(mentorApplications)
        .set({ status: 'approved', reviewedBy: adminId, reviewedAt: now, updatedAt: now })
        .where(eq(mentorApplications.id, row.id));
      await tx
        .update(users)
        .set({ roles: sql`case when 'mentor' = any(${users.roles}) then ${users.roles} else array_append(${users.roles}, 'mentor') end` })
        .where(eq(users.id, row.userId));
      const p = row.payload;
      await tx
        .insert(mentorProfiles)
        .values({
          userId: row.userId,
          headline: p.headline,
          bio: p.bio,
          expertiseTags: p.expertiseTags,
          languages: p.languages,
          approvedAt: now,
        })
        .onConflictDoUpdate({
          target: mentorProfiles.userId,
          set: {
            headline: p.headline,
            bio: p.bio,
            expertiseTags: p.expertiseTags,
            languages: p.languages,
            approvedAt: now,
            updatedAt: now,
          },
        });
    });
  }

  async reject(adminId: string, applicationId: string, reason: string): Promise<void> {
    const now = new Date();
    const [updated] = await this.db
      .update(mentorApplications)
      .set({ status: 'rejected', reviewNotes: reason, reviewedBy: adminId, reviewedAt: now, updatedAt: now })
      .where(and(eq(mentorApplications.id, applicationId), eq(mentorApplications.status, 'submitted')))
      .returning({ id: mentorApplications.id });
    if (updated) return;
    const [exists] = await this.db
      .select({ id: mentorApplications.id })
      .from(mentorApplications)
      .where(eq(mentorApplications.id, applicationId));
    if (!exists) throw notFound();
    throw invalidState('Only submitted applications can be rejected');
  }
}
