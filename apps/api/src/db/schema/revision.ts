import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgSchema, primaryKey, real, text, time, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { syllabusNodes } from './catalog';
import { users } from './identity';

export const revision = pgSchema('revision');

export const CARD_TYPES = ['qa', 'cloze', 'mistake'] as const;
export const CARD_STATES = ['new', 'learning', 'review', 'relearning', 'suspended', 'archived'] as const;
export const CARD_SOURCE_TYPES = ['note_source', 'note_section', 'lesson', 'question', 'mistake'] as const;
export const CARD_CREATORS = ['user', 'rule'] as const;
export const REVIEW_RATINGS = ['again', 'hard', 'good', 'easy'] as const;
export const REVISION_SESSION_SOURCES = ['due', 'subject', 'notes', 'wrong_questions', 'bookmarked', 'lesson'] as const;
export const REVISION_SESSION_STATUSES = ['active', 'paused', 'finished', 'abandoned'] as const;

/** Where a card came from: the id of the source row plus a few display fields. The text itself is copied into `sourceSnapshot`. */
export interface CardSourceRef {
  id: string;
  /** Note id for note sources, lesson (activity) id for lessons, question id for questions. */
  parentId?: string;
  anchor?: Record<string, unknown>;
}
export interface CardSourceSnapshot {
  text: string;
  /** Short "where from" line shown on the card. */
  label: string;
  textHash: string;
}

export const cards = revision.table(
  'cards',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type', { enum: CARD_TYPES }).notNull(),
    front: text('front').notNull(),
    back: text('back').notNull(),
    sourceType: text('source_type', { enum: CARD_SOURCE_TYPES }),
    sourceRef: jsonb('source_ref').$type<CardSourceRef>(),
    /** `<sourceType>:<id>[:n]`: one live card per passage, question or mistake. */
    sourceKey: text('source_key'),
    sourceSnapshot: jsonb('source_snapshot').$type<CardSourceSnapshot>(),
    subjectNodeId: uuid('subject_node_id').references(() => syllabusNodes.id),
    topicNodeId: uuid('topic_node_id').references(() => syllabusNodes.id),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdBy: text('created_by', { enum: CARD_CREATORS }).notNull().default('user'),
    state: text('state', { enum: CARD_STATES }).notNull().default('new'),
    /** Seeded demo card, shown with a "Sample" label. */
    isSample: boolean('is_sample').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('cards_user_state_idx').on(t.userId, t.state),
    index('cards_user_subject_idx').on(t.userId, t.subjectNodeId),
    uniqueIndex('cards_user_source_key_uq')
      .on(t.userId, t.sourceKey)
      .where(sql`${t.sourceKey} is not null and ${t.deletedAt} is null`),
  ],
);

export const cardSchedule = revision.table(
  'card_schedule',
  {
    cardId: uuid('card_id')
      .primaryKey()
      .references(() => cards.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    intervalDays: real('interval_days').notNull().default(0),
    ease: real('ease').notNull().default(2.5),
    reps: integer('reps').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    schedulerVersion: integer('scheduler_version').notNull().default(1),
  },
  (t) => [index('card_schedule_user_due_idx').on(t.userId, t.dueAt)],
);

export const revisionSessions = revision.table(
  'revision_sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    source: text('source', { enum: REVISION_SESSION_SOURCES }).notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status', { enum: REVISION_SESSION_STATUSES }).notNull().default('active'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('revision_sessions_user_idx').on(t.userId, t.status)],
);

export const sessionCards = revision.table(
  'session_cards',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => revisionSessions.id, { onDelete: 'cascade' }),
    cardId: uuid('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    rating: text('rating', { enum: REVIEW_RATINGS }),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.cardId] })],
);

export const reviewLogs = revision.table(
  'review_logs',
  {
    id: uuid('id').primaryKey(),
    cardId: uuid('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    sessionId: uuid('session_id').references(() => revisionSessions.id, { onDelete: 'set null' }),
    /** Client-chosen sequence number: replaying the same answer (offline retry) is a no-op. */
    clientSeq: integer('client_seq'),
    ratedAt: timestamp('rated_at', { withTimezone: true }).notNull(),
    rating: text('rating', { enum: REVIEW_RATINGS }).notNull(),
    timeMs: integer('time_ms'),
    prevState: text('prev_state', { enum: CARD_STATES }).notNull(),
    nextState: text('next_state', { enum: CARD_STATES }).notNull(),
    /** The schedule row before this rating: what Undo restores. */
    prevSchedule: jsonb('prev_schedule').$type<Record<string, unknown>>().notNull(),
    nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull(),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
  },
  (t) => [
    index('review_logs_user_rated_idx').on(t.userId, t.ratedAt),
    index('review_logs_card_idx').on(t.cardId, t.ratedAt),
    unique('review_logs_session_card_seq_uq').on(t.sessionId, t.cardId, t.clientSeq),
  ],
);

export const revisionPrefs = revision.table('revision_prefs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  dailyReviewLimit: integer('daily_review_limit').notNull().default(30),
  newLimit: integer('new_limit').notNull().default(10),
  /** Stored for the notifications phase; nothing is sent yet. */
  reminderTime: time('reminder_time'),
});
