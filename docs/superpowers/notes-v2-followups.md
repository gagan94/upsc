# Notes v2 follow-ups

## Do after the live check
- **Drop the old columns** in a later migration, once the live check passes: `notes.user_notes.kind`, `body_doc`, `body_text` (the data now lives in `note_sections`). They are left in place so a rollback is safe.
- **Run `notes:reindex`** after every deploy that changes how text is split into search units.

## Deferred by design (owner decisions)
- Handwritten notes and OCR review; annotations on lessons (Learn phase); download/export; sharing; images, tables and links in the editor.
- The lesson reader is basic (headings, paragraphs, lists; other block types are ignored). Progress, bookmarks, quizzes and annotations come with Learn. Selecting across two paragraphs is not allowed (the user is asked to select inside one). A selection inside a list is matched by its text if the exact position differs.
- "Add to revision" is a disabled button in the editor until the Revision phase.

## Known gaps
- Search matches whole words, prefixes and stems only: no inside-word or typo matching.
- Body text of lessons in subjects that need a plan is not searchable (only summary and headings), so search cannot leak paid text.
- Offset cursors on lists: paging can skip or repeat a row if notes change between pages.
- `scripts/e2e/phase2.mjs` is superseded by `notes-v2.mjs` for the Notes pages (its editor steps no longer match); its search/isolation steps are still valid for reference.
- Topic filter on the notes home (`?topic=`) works through the URL but the Filters dialog only offers subject.
