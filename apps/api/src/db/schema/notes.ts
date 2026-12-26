import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { syllabusNodes } from './catalog';
import { users } from './identity';

export const notes = pgSchema('notes');

export const NOTEBOOK_KINDS = ['subject', 'custom', 'system'] as const;
/** @deprecated Notes no longer have a type (a note mixes typed text and saved excerpts). Column kept until the cleanup migration. */
export const NOTE_KINDS = ['typed'] as const;
export const NOTE_SOURCE_TYPES = ['lesson'] as const;
export const SOURCE_STATUSES = ['ok', 'changed', 'unavailable'] as const;
export const UNIT_KINDS = ['note_title', 'section_title', 'section_text', 'excerpt'] as const;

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
    /** @deprecated No note type any more; dropped by the cleanup migration. */
    kind: text('kind', { enum: NOTE_KINDS }).notNull().default('typed'),
    title: text('title').notNull(),
    /** @deprecated Body now lives in `note_sections`; kept (read-only) until the cleanup migration. */
    bodyDoc: jsonb('body_doc').$type<NoteDoc>(),
    /** @deprecated See `bodyDoc`. */
    bodyText: text('body_text').notNull().default(''),
    /** Note-level topic (optional). A section's own topic overrides it. */
    syllabusNodeId: uuid('syllabus_node_id').references(() => syllabusNodes.id),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    pinned: boolean('pinned').notNull().default(false),
    /** Version of the note's metadata (title, tags, notebook, pinned, topic, section order). Section bodies have their own version. */
    version: integer('version').notNull().default(1),
    /** Cached for list rows. */
    sectionCount: integer('section_count').notNull().default(1),
    sourceCount: integer('source_count').notNull().default(0),
    preview: text('preview').notNull().default(''),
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

/** An ordered part of a note. Holds typed text and `sourceExcerpt` blocks side by side. */
export const noteSections = notes.table(
  'note_sections',
  {
    id: uuid('id').primaryKey(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => userNotes.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('Section 1'),
    position: integer('position').notNull(),
    bodyDoc: jsonb('body_doc').$type<NoteDoc>().notNull(),
    /** Typed text only (saved excerpts are indexed from `note_sources`). Derived on the server. */
    bodyText: text('body_text').notNull().default(''),
    /** Section topic (optional); overrides the note topic for this section. */
    syllabusNodeId: uuid('syllabus_node_id').references(() => syllabusNodes.id),
    /** Optimistic lock for this section's body and title. */
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('note_sections_note_pos_idx').on(t.noteId, t.position), index('note_sections_deleted_idx').on(t.deletedAt)],
);

export interface SourceAnchor {
  blockId: string;
  start: number;
  end: number;
  second?: number;
}

/**
 * A passage saved into a note section from a source (a lesson for now). The quote and the provenance
 * snapshot are immutable; only the explicit "update from source" action changes them (keeping `previous`).
 */
export const noteSources = notes.table(
  'note_sources',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    noteId: uuid('note_id')
      .notNull()
      .references(() => userNotes.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => noteSections.id, { onDelete: 'cascade' }),
    sourceType: text('source_type', { enum: NOTE_SOURCE_TYPES }).notNull(),
    /** catalog.activities.id for lessons. */
    sourceId: uuid('source_id').notNull(),
    anchor: jsonb('anchor').$type<SourceAnchor>().notNull(),
    quote: text('quote').notNull(),
    quoteHash: text('quote_hash').notNull(),
    sourceTextHash: text('source_text_hash').notNull(),
    lessonTitle: text('lesson_title').notNull(),
    moduleId: uuid('module_id'),
    moduleTitle: text('module_title'),
    subjectNodeId: uuid('subject_node_id').references(() => syllabusNodes.id),
    subjectTitle: text('subject_title'),
    topicNodeId: uuid('topic_node_id').references(() => syllabusNodes.id),
    topicTitle: text('topic_title'),
    lessonSectionIndex: integer('lesson_section_index'),
    lessonSectionHeading: text('lesson_section_heading'),
    status: text('status', { enum: SOURCE_STATUSES }).notNull().default('ok'),
    /** Old quote and snapshot before an "update from source". */
    previous: jsonb('previous').$type<Record<string, unknown>>(),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
  },
  (t) => [
    index('note_sources_note_idx').on(t.noteId),
    index('note_sources_section_idx').on(t.sectionId),
    unique('note_sources_section_quote_uq').on(t.sectionId, t.sourceId, t.quoteHash),
  ],
);

/**
 * One row per searchable piece of text (a title, a paragraph of the user's own writing, or a saved excerpt),
 * with where it sits (note, section) and where it comes from (subject, topic, lesson section).
 * Rebuilt in the same transaction as every write to the section it belongs to.
 */
export const searchUnits = notes.table(
  'search_units',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    noteId: uuid('note_id')
      .notNull()
      .references(() => userNotes.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id').references(() => noteSections.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id').references(() => noteSources.id, { onDelete: 'cascade' }),
    unitKind: text('unit_kind', { enum: UNIT_KINDS }).notNull(),
    text: text('text').notNull(),
    subjectNodeId: uuid('subject_node_id').references(() => syllabusNodes.id),
    topicNodeId: uuid('topic_node_id').references(() => syllabusNodes.id),
    lessonActivityId: uuid('lesson_activity_id'),
    lessonSectionHeading: text('lesson_section_heading'),
    lessonSectionIndex: integer('lesson_section_index'),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('search_units_user_note_idx').on(t.userId, t.noteId),
    index('search_units_section_idx').on(t.sectionId),
    index('search_units_simple_idx').using('gin', sql`to_tsvector('simple', ${t.text})`),
    index('search_units_english_idx').using('gin', sql`to_tsvector('english', ${t.text})`),
  ],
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
