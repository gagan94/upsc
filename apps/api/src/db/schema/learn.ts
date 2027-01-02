import { index, integer, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { activities } from './catalog';
import { users } from './identity';

export const learn = pgSchema('learn');

/** One row per student and lesson, created the first time they read it. No row means not started. */
export const lessonProgress = learn.table(
  'lesson_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['in_progress', 'completed'] }).notNull().default('in_progress'),
    sectionsSeen: integer('sections_seen')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    progressPct: integer('progress_pct').notNull().default(0),
    lastSection: integer('last_section').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.activityId] }), index('lesson_progress_recent_idx').on(t.userId, t.status, t.updatedAt)],
);
