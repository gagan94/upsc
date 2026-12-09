import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, pgSchema, primaryKey, real, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { syllabusNodes } from './catalog';
import { users } from './identity';

export const affairs = pgSchema('affairs');

export const ARTICLE_SOURCES = ['the_hindu', 'indian_express', 'pib', 'other'] as const;
export const ARTICLE_STATUSES = ['received', 'published', 'needs_review', 'retracted'] as const;
export const ARTICLE_VERIFICATION = ['platform_sample', 'pending', 'verified'] as const;
export const MAP_ORIGINS = ['producer', 'rule', 'editor'] as const;
export const EXAM_USES = ['prelims', 'mains', 'both'] as const;

export interface Block {
  id?: string;
  type: 'heading' | 'paragraph' | 'list' | 'quote';
  text?: string;
  items?: string[];
  ordered?: boolean;
  level?: 2 | 3;
}
export interface Highlight {
  id: string;
  blockId: string;
  start: number;
  end: number;
  quote: string;
  createdAt: string;
}

export const articles = affairs.table(
  'articles',
  {
    id: uuid('id').primaryKey(),
    source: text('source', { enum: ARTICLE_SOURCES }).notNull(),
    sourceArticleId: text('source_article_id').notNull(),
    url: text('url'),
    title: text('title').notNull(),
    author: text('author'),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    language: text('language').notNull().default('en'),
    bodyBlocks: jsonb('body_blocks').$type<Block[]>(),
    bodyText: text('body_text'),
    summary: text('summary').notNull().default(''),
    brief: text('brief').notNull().default(''),
    gsPapers: text('gs_papers').array().notNull().default(sql`'{}'::text[]`),
    subjectIds: uuid('subject_ids').array().notNull().default(sql`'{}'::uuid[]`),
    examUse: text('exam_use').array().notNull().default(sql`'{}'::text[]`),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    readMinutes: integer('read_minutes').notNull().default(1),
    redistributionAllowed: boolean('redistribution_allowed').notNull().default(false),
    status: text('status', { enum: ARTICLE_STATUSES }).notNull().default('received'),
    retractReason: text('retract_reason'),
    retractedAt: timestamp('retracted_at', { withTimezone: true }),
    verificationStatus: text('verification_status', { enum: ARTICLE_VERIFICATION }).notNull().default('pending'),
    isSample: boolean('is_sample').notNull().default(false),
    verifiedBy: uuid('verified_by').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('articles_source_uq').on(t.source, t.sourceArticleId),
    index('articles_published_idx').on(t.publishedAt.desc(), t.id),
    index('articles_gs_idx').using('gin', t.gsPapers),
    index('articles_subjects_idx').using('gin', t.subjectIds),
    index('articles_fts_idx').using(
      'gin',
      sql`to_tsvector('english', ${t.title} || ' ' || ${t.summary} || ' ' || coalesce(${t.bodyText}, ''))`,
    ),
  ],
);

export const articleAnalysis = affairs.table('article_analysis', {
  articleId: uuid('article_id')
    .primaryKey()
    .references(() => articles.id),
  prelimsPoints: jsonb('prelims_points').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  mainsAngles: jsonb('mains_angles').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  overview: text('overview').notNull().default(''),
  origin: text('origin', { enum: MAP_ORIGINS }).notNull().default('producer'),
});

export const articleSyllabusMap = affairs.table(
  'article_syllabus_map',
  {
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id),
    syllabusNodeId: uuid('syllabus_node_id')
      .notNull()
      .references(() => syllabusNodes.id),
    examUse: text('exam_use', { enum: EXAM_USES }).notNull(),
    confidence: real('confidence').notNull(),
    origin: text('origin', { enum: MAP_ORIGINS }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.syllabusNodeId] })],
);

export const userArticleState = affairs.table(
  'user_article_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id),
    readAt: timestamp('read_at', { withTimezone: true }),
    bookmarkedAt: timestamp('bookmarked_at', { withTimezone: true }),
    lastPosition: real('last_position'),
    highlights: jsonb('highlights').$type<Highlight[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.articleId] })],
);

export const digests = affairs.table(
  'digests',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind', { enum: ['weekly'] }).notNull().default('weekly'),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    status: text('status', { enum: ['draft', 'published'] }).notNull().default('draft'),
    title: text('title').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    editorId: uuid('editor_id').references(() => users.id),
  },
  (t) => [unique('digests_kind_period_uq').on(t.kind, t.periodStart)],
);

export const digestItems = affairs.table(
  'digest_items',
  {
    digestId: uuid('digest_id')
      .notNull()
      .references(() => digests.id),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id),
    groupKey: text('group_key').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.digestId, t.articleId] })],
);

export const ingestLog = affairs.table(
  'ingest_log',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    payloadHash: text('payload_hash').notNull(),
    result: text('result', { enum: ['created', 'duplicate', 'updated', 'retracted', 'rejected'] }).notNull(),
    articleId: uuid('article_id'),
    error: text('error'),
  },
  (t) => [index('ingest_log_received_idx').on(t.receivedAt.desc())],
);

export const articleReports = affairs.table('article_reports', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  articleId: uuid('article_id')
    .notNull()
    .references(() => articles.id),
  kind: text('kind', { enum: ['mapping', 'error'] }).notNull(),
  message: text('message').notNull(),
  status: text('status', { enum: ['open', 'resolved'] }).notNull().default('open'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
