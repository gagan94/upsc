# Phase 2 follow-ups (Notes & Search)

Phase 2 was narrowed on 2026-12-08: **Current Affairs is deferred** (plan kept in `plans/2026-12-07-phase-2-current-affairs-and-notes.md`, its notes and search tasks are superseded by `plans/2026-12-08-phase-2-notes-and-search.md`).

## Deferred by design
- **Current Affairs** (ingestion API, feed, reader, "save passage to note"), News and Forum search tabs ("Coming soon").
- Handwritten notes / OCR, annotations, offline editing, note sharing, image/table/link blocks in the editor.
- Ask AI is still a stub: the search "Ask AI about …" button only opens the panel with the question pre-filled (Phase 3).

## Known gaps (none blocks the demo)
- **Editor Delete has no Undo toast**: it moves the note to Trash and returns to `/notes`; restore from Trash. Delete also does not flush pending edits first.
- **Offset cursors** for notes and search lists: paging can skip or repeat a row if notes change between pages. Switch to keyset paging if lists grow.
- **Lesson search results link to `/learn`** (no lesson reader route until Phase 8). `locked` for a lesson means its subject has an entitlement key.
- Trash purge is lazy (on `GET /notes?deleted=true`) plus the `notes:purge` CLI; there is no scheduled job.
- Search uses Postgres full-text (English). No typo tolerance; the empty state shows suggestions only.
- Seed notes are upserted only while `version = 1`, so a student's edits to a sample note are kept on re-seed, but a note edited and then deleted is not re-created.
- The editor body is compared with `isDeepStrictEqual` for no-op detection; very large documents (up to the 200,000-character cap) re-send in full on each save.

## Not yet done (needs the owner's accounts)
- Live migration (`0011_light_doorman.sql`), seed, deploy and `phase2.mjs` run against Neon/Supabase/Render/Vercel. See `docs/demo/phase-2.md`.
- Visual comparison of overview, editor, trash and palette against Figma nodes `513:80023` and `513:80192`.
