import { sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';

export const PREVIEW_CHARS = 140;

/**
 * Recomputes the cached list columns of a note (section count, excerpt count, preview) after any section or source
 * change. `touch` also moves `updated_at` so "Continue editing" and sorting follow real edits.
 */
export async function refreshNoteCache(ex: Db, noteId: string, touch = false): Promise<void> {
  await ex.execute(sql`
    UPDATE notes.notes n SET
      section_count = (SELECT count(*) FROM notes.note_sections s WHERE s.note_id = n.id AND s.deleted_at IS NULL),
      source_count = (SELECT count(*) FROM notes.note_sources x WHERE x.note_id = n.id),
      preview = coalesce((
        SELECT left(regexp_replace(s.body_text, '[[:space:]]+', ' ', 'g'), ${PREVIEW_CHARS})
        FROM notes.note_sections s
        WHERE s.note_id = n.id AND s.deleted_at IS NULL AND length(btrim(s.body_text)) > 0
        ORDER BY s.position, s.created_at LIMIT 1), '')
      ${touch ? sql`, updated_at = now()` : sql``}
    WHERE n.id = ${noteId}`);
}
