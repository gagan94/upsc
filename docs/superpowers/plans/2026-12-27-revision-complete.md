# Revision: complete build plan

> Replaces the **Revision** tasks (R1–R10) of `2026-12-19-notes-revision-learn.md`, adapted to what Notes v2 actually built. Notes is done; Learn comes after this.

## 0. Decisions applied (defaults; tell me to change any)
- **Scheduler:** simple SM-2 style (master plan §8), deterministic, versioned (`scheduler_version = 1`), day boundaries in the user's timezone (default Asia/Kolkata). 4 buttons: Forgot / Partly / Remembered / Easy.
- **Limits:** 30 reviews/day, 10 new/day, editable in Settings. Reminders are stored, not delivered (needs notifications phase).
- **Mistake cards are the one exception to "drafts only":** a wrong or guessed practice answer makes a mistake card automatically (due tomorrow, then 3 and 7 days). They are the student's own errors, they appear labelled as mistakes, and can be suspended or deleted. "Add my mistakes" also fills in cards for older mistakes.
- **No AI.** Cards are made by the student or by plain rules from a source; they always appear as **drafts** the student confirms. No card is ever scheduled silently.
- **Card types built:** question-and-answer, cloze (fill the blank), mistake (from a wrong or guessed practice answer). Mains outline and current-affairs cards are not built (those sources do not exist yet).
- **Sources a card can come from:** a saved lesson passage in a note, a whole note section, a lesson passage, a practice question, a mistake entry. A card keeps a snapshot of the source text and a link back; "Open source" uses the existing changed/unavailable checks.
- **Notes link:** the editor's disabled "Add to revision" button becomes live (per section, per saved passage).
- Seeded cards are labelled **Sample**.

## 1. Data (schema `revision`, one migration)
`cards`, `card_schedule`, `review_logs` (idempotent by session+card+client_seq), `revision_sessions`, `session_cards`, `revision_prefs`. Source dedupe: a unique partial index on `(user_id, source_key)` for live cards.

## 2. API
`GET /revision/overview` · cards CRUD + bulk + suspend/archive/reschedule · `POST /revision/from-source` (returns drafts) · `POST /revision/cards/confirm` · sessions (create, get, answer, undo, pause, resume, finish, recap) · `GET /revision/schedule` · `GET /revision/trends` · `GET/PUT /revision/prefs`. Every route: user isolation (404 for another user's rows), entitlement `revision.basic` (`revision.analytics` for trends).

## 3. Tasks (each = failing tests → implement → pass → commit)
- **R1** Schema + migration + pure scheduler with fixture tests (≥ 40 cases), property tests, timezone day boundaries, undo, caps.
- **R2** Cards API.
- **R3** Sessions API: queue, idempotent answer, pause/resume (24 h expiry), undo, finish, recap, overview, schedule.
- **R4** Create from source: rule-based drafts, confirm; mistake cards created from wrong/guessed practice answers (1, 3, 7 days); backfill for existing mistakes.
- **R5** Web: `/revision` overview (today's review, scheduled cards, filters, mistake notebook row, subject recall, resume), empty state.
- **R6** Web: review session page (prompt, reveal, 4 ratings, keyboard, pause, open source, finish) and recap; ratings queued locally when offline and replayed in order.
- **R7** Web: setup dialog, card editor, cards-saved, filters, schedule dialog; enable "Add to revision" in the Notes editor.
- **R8** Trends API + page.
- **R9** Integrations: Home queue widget, Settings limits.
- **R10** Seed ~30 sample cards, `scripts/e2e/revision.mjs`, runbook `docs/demo/revision.md`, follow-ups, progress docs.

Revision is complete when R10 passes on the live demo. Estimate 3–3.5 weeks solo.

## 4. Risks
- Time zones and "due today": all due dates are stored as instants at local midnight; tests pin the clock and zone.
- Double submits and offline replay: the answer endpoint is idempotent by client sequence number.
- Cards drifting from their source: snapshot plus the existing source check, never an automatic overwrite.
