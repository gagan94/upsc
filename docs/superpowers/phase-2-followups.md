# Phase 2 follow-ups (Notes, Search & Current Affairs)

Phase 2 was first narrowed to Notes & Search (2026-12-08); Current Affairs was then built on the same branch (2026-12-09) from `plans/2026-12-07-phase-2-current-affairs-and-notes.md`.

## Deferred by design
- Forum search tab ("Coming soon"). The News tab is live.
- Handwritten notes / OCR, annotations, offline editing, note sharing, image/table/link blocks in the editor.
- Ask AI is still a stub: the search "Ask AI about …" button only opens the panel with the question pre-filled (Phase 3).

## Current Affairs: decisions and gaps
- **Sample content only.** The 21 seed articles are original illustrative text, labelled "Sample article"; there is no real news service yet. The mock producer and `INGEST_MARK_SAMPLE=true` stand in for it.
- **Explain with AI** is a disabled button ("Coming with Ask AI") until Phase 3.
- **Reading does not auto-complete the planner task** created by "Add to planner"; mark the task done yourself.
- **Mains-only articles** (no Prelims subject notebook) file their saved notes into "Mains enrichment" rather than "Unfiled" (deviation from the plan, more useful).
- **`GET /affairs/home`** is the Home widget's path (the plan said `/home/affairs`).
- **`--retract` takes the article id** the API returned, not the publisher's `sourceArticleId`.
- Selection offsets are over each block's text (list items joined by newline); selections that cross blocks are clipped to the first block.
- Today's feed falls back to the latest earlier day with articles (a notice says so); Archive defaults to the last 30 days ending yesterday.
- Visual comparison with the Figma frames (feed `98:3939`, reader `446:73700`, digests `129:8285`…) has not been done.

## Known gaps (none blocks the demo)
- **Editor Delete has no Undo toast**: it moves the note to Trash and returns to `/notes`; restore from Trash. Delete also does not flush pending edits first.
- **Offset cursors** for notes and search lists: paging can skip or repeat a row if notes change between pages. Switch to keyset paging if lists grow.
- **Lesson search results link to `/learn`** (no lesson reader route until Phase 8). `locked` for a lesson means its subject has an entitlement key.
- Trash purge is lazy (on `GET /notes?deleted=true`) plus the `notes:purge` CLI; there is no scheduled job.
- Search uses Postgres full-text (English). No typo tolerance; the empty state shows suggestions only.
- Seed notes are upserted only while `version = 1`, so a student's edits to a sample note are kept on re-seed, but a note edited and then deleted is not re-created.
- The editor body is compared with `isDeepStrictEqual` for no-op detection; very large documents (up to the 200,000-character cap) re-send in full on each save.

## Not yet done (needs the owner's accounts)
- Live migrations (`0011`–`0013`), seed, `INGEST_SECRET` / `INGEST_MARK_SAMPLE` on Render, deploy and `phase2.mjs` run (with `INGEST_SECRET` for scenario d) against Neon/Supabase/Render/Vercel. See `docs/demo/phase-2.md`.
- Visual comparison of overview, editor, trash, palette, feed, reader and digests against the Figma nodes named in the plan.
