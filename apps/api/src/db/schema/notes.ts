import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { syllabusNodes } from './catalog';
import { users } from './identity';

export const notes = pgSchema('notes');

export const NOTEBOOK_KINDS = ['subject', 'custom', 'system'] as const;
export const NOTE_KINDS = ['typed', 'source_excerpt'] as const;

export interface NoteMark {
  type: 'bold' | 'italic' | 'highlight';
}
export interface NoteNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: NoteNode[];
  text?: string;
  marks?: NoteMark[];
}
/** Tiptap-compatible document (validated by `noteDocSchema`). */
export interface NoteDoc {
  type: 'doc';
  content: NoteNode[];
}

export const notebooks = notes.table(
  'notebooks',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    syllabusNodeId: uuid('syllabus_node_id').references(() => syllabusNodes.id),
    kind: text('kind', { enum: NOTEBOOK_KINDS }).notNull(),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('notebooks_user_name_uq').on(t.userId, t.name)],
);

export const userNotes = notes.table(
  'notes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    notebookId: uuid('notebook_id')
      .notNull()
      .references(() => notebooks.id),
    kind: text('kind', { enum: NOTE_KINDS }).notNull().default('typed'),
    title: text('title').notNull(),
    bodyDoc: jsonb('body_doc').$type<NoteDoc>().notNull(),
    bodyText: text('body_text').notNull().default(''),
    syllabusNodeId: uuid('syllabus_node_id').references(() => syllabusNodes.id),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    pinned: boolean('pinned').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('notes_user_updated_idx').on(t.userId, t.updatedAt.desc()),
    index('notes_user_notebook_idx').on(t.userId, t.notebookId),
    index('notes_user_deleted_idx').on(t.userId, t.deletedAt),
    index('notes_fts_idx').using('gin', sql`to_tsvector('english', ${t.title} || ' ' || ${t.bodyText})`),
  ],
);

export interface NoteSourceSnapshot {
  title: string;
  source: string;
  publishedAt: string;
  url: string | null;
  isSample: boolean;
}

export const noteSources = notes.table(
  'note_sources',
  {
    id: uuid('id').primaryKey(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => userNotes.id),
    sourceType: text('source_type', { enum: ['article'] }).notNull().default('article'),
    /** Plain id (no FK) so a note outlives its source. */
    sourceId: uuid('source_id').notNull(),
    anchor: jsonb('anchor').$type<{ blockId: string; start: number; end: number }>(),
    /** `blockId:start:end`, or `ref` for a full-reference source. */
    anchorHash: text('anchor_hash').notNull(),
    quote: text('quote'),
    snapshot: jsonb('snapshot').$type<NoteSourceSnapshot>().notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
    status: text('status', { enum: ['ok', 'changed', 'unavailable'] }).notNull().default('ok'),
  },
  (t) => [unique('note_sources_uq').on(t.noteId, t.sourceId, t.anchorHash), index('note_sources_source_idx').on(t.sourceId)],
);

export const recentSearches = notes.table(
  'recent_searches',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    q: text('q').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.q] })],
);
