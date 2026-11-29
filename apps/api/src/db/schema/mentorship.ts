import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity';
import { tasks } from './planner';

export const mentorship = pgSchema('mentorship');

export const APPLICATION_STATUSES = ['draft', 'submitted', 'approved', 'rejected'] as const;
export const BOOKING_STATUSES = ['confirmed', 'completed'] as const;
export const REVIEW_STATUSES = ['visible', 'removed'] as const;

export interface ApplicationPayload {
  fullName: string;
  headline: string;
  background: string;
  expertiseTags: string[];
  languages: string[];
  bio: string;
  credentials: { label: string; link: string }[];
}

export interface SuggestedTask {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  dueDate: string | null;
}

export const mentorApplications = mentorship.table(
  'mentor_applications',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    payload: jsonb('payload').$type<ApplicationPayload>().notNull(),
    status: text('status', { enum: APPLICATION_STATUSES }).notNull().default('draft'),
    reviewNotes: text('review_notes'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('mentor_applications_open_user_idx')
      .on(t.userId)
      .where(sql`status in ('draft','submitted')`),
  ],
);

export const mentorProfiles = mentorship.table('mentor_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  headline: text('headline').notNull(),
  bio: text('bio').notNull(),
  expertiseTags: text('expertise_tags').array().notNull(),
  languages: text('languages').array().notNull(),
  sessionMinutes: integer('session_minutes').notNull().default(30),
  meetingLink: text('meeting_link'),
  timezone: text('timezone').notNull().default('Asia/Kolkata'),
  acceptsNew: boolean('accepts_new').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  approvedAt: timestamp('approved_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const availabilityRules = mentorship.table(
  'availability_rules',
  {
    id: uuid('id').primaryKey(),
    mentorId: uuid('mentor_id')
      .notNull()
      .references(() => mentorProfiles.userId),
    /** 0 = Monday ... 6 = Sunday */
    weekday: integer('weekday').notNull(),
    startMinute: integer('start_minute').notNull(),
    endMinute: integer('end_minute').notNull(),
  },
  (t) => [
    check('availability_rules_weekday_chk', sql`${t.weekday} >= 0 and ${t.weekday} <= 6`),
    check('availability_rules_window_chk', sql`${t.startMinute} >= 0 and ${t.startMinute} < ${t.endMinute} and ${t.endMinute} <= 1440`),
    index('availability_rules_mentor_idx').on(t.mentorId),
  ],
);

export const availabilityBlocks = mentorship.table(
  'availability_blocks',
  {
    id: uuid('id').primaryKey(),
    mentorId: uuid('mentor_id')
      .notNull()
      .references(() => mentorProfiles.userId),
    blockDate: date('block_date').notNull(),
  },
  (t) => [unique('availability_blocks_mentor_date_uq').on(t.mentorId, t.blockDate)],
);

export const bookings = mentorship.table(
  'bookings',
  {
    id: uuid('id').primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id),
    mentorId: uuid('mentor_id')
      .notNull()
      .references(() => mentorProfiles.userId),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    goal: text('goal').notNull(),
    status: text('status', { enum: BOOKING_STATUSES }).notNull().default('confirmed'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('bookings_mentor_start_uq').on(t.mentorId, t.startAt),
    index('bookings_student_start_idx').on(t.studentId, t.startAt),
  ],
);

export const mentorFeedback = mentorship.table('mentor_feedback', {
  bookingId: uuid('booking_id')
    .primaryKey()
    .references(() => bookings.id),
  wentWell: text('went_well').notNull(),
  improve: text('improve').notNull(),
  nextAction: text('next_action').notNull(),
  tasks: jsonb('tasks').$type<SuggestedTask[]>().notNull().default(sql`'[]'::jsonb`),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
});

export const feedbackTaskAdds = mentorship.table(
  'feedback_task_adds',
  {
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    suggestionId: text('suggestion_id').notNull(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.suggestionId] })],
);

export const mentorReviews = mentorship.table(
  'mentor_reviews',
  {
    bookingId: uuid('booking_id')
      .primaryKey()
      .references(() => bookings.id),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id),
    mentorId: uuid('mentor_id')
      .notNull()
      .references(() => mentorProfiles.userId),
    stars: integer('stars').notNull(),
    body: text('body').notNull(),
    status: text('status', { enum: REVIEW_STATUSES }).notNull().default('visible'),
    removedBy: uuid('removed_by').references(() => users.id),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('mentor_reviews_stars_chk', sql`${t.stars} >= 1 and ${t.stars} <= 5`),
    index('mentor_reviews_mentor_idx').on(t.mentorId),
  ],
);
