# Notes gaps + Revision + Learn — Implementation Plan

> **Update 2026-12-26: Notes is BUILT** (see `2026-12-19-notes-complete.md`, `docs/demo/notes-v2.md`). Live verification is pending the owner. Revision starts only after that.


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.
>
> **Status: DRAFT for owner approval (2026-12-19). No product code until the owner approves this plan and answers the open questions at the end** (project rule in `CLAUDE.md`). Nothing here is built.

> **UPDATE 2026-12-19 (owner feedback): Notes is now planned in `2026-12-19-notes-complete.md` and is built FIRST, before Revision.** That document **supersedes** this file's Notes material: tasks N1–N10, the note `kind`/type labels, all export and download work (N4, Export dialog, "Download" buttons), OCR review and handwritten upload/viewer (N7–N9), and the notes search notes in §8. Notes now have **sections**; excerpts saved from Learn store subject, topic and lesson section; global search is word-level with a breadcrumb per hit. Revision and Learn sections below are unchanged except that they build on the new Notes model (cards and lesson hooks use `from-source` with a note section). Build order: **Notes → Revision → Learn.**

**Goal:** Close the gap between the Figma designs and the app for three study areas, end to end (database, API, web, seed data, tests):
1. **Notes gaps:** note types and linked sources, "Source changed / unavailable", add-to-revision, handwritten pages with scan preview and OCR review, annotations, export/download, notebook page, note tools, Ask-AI-on-note seam.
2. **Revision (new module):** cards, a spaced-repetition scheduler, recall sessions, overview, schedule, filters, trends, mistake notebook re-attempts, create-from-source flows.
3. **Learn (build the real module):** Continue-learning home, subject/module/topic pages, focus reader, video lessons, lesson progress, quick checks, lesson-complete and module recap, topic PYQs, Mains connections, related resources, learning notes, plus the admin authoring needed to load real lessons.

**This plan reorders earlier decisions (needs owner confirmation, see Q1):** `DECISIONS.md` D16/D21 put Learn last (Phase 8) and Revision in Phase 4 after AI. The owner now wants all three built together. Nothing in the plan forces AI to be built first: every AI step sits behind an interface with a non-AI default (see "AI seam").

**Figma source:** file `6iaUE9cOXWyq5SbDe5esKm`; node ids per screen below (indexed in `docs/specs/figma/FRAME_INDEX.md`). The file has not changed since the index was made (all 1,041 top-level ids match), so the frames in the index are the full design set. Screens were compared on 2026-12-19 (Learn home, reader, subject modules, module recap, Notes overview, note editor, handwritten viewer, Revision overview, recall session, session recap).

**Specs:** `docs/specs/05-learn-content.md`, `11-revision-flashcards.md`, `13-notes.md`, `20-data-model.md`, `03` (entitlements), `04` (search), `99-roadmap.md` §2. Conventions and reference code: `docs/superpowers/plans/2026-12-08-phase-2-notes-and-search.md`, `apps/api/src/{notes,search,planner,practice,catalog,billing,seed}`, `apps/web/src/{components,lib,app}`.

---

## 1. What exists today (verified in the repo, 2026-12-19)

| Area | Built | Missing |
|---|---|---|
| Catalog | `catalog.{syllabus_nodes, subjects, modules, activities, lessons}`; `GET /learn/subjects` (counts only); admin syllabus controller; seed: 8 subjects, 15 sample lessons, block JSON (`heading`, `paragraph`, `list`) | unlock rules, entitlement key per activity, video/transcript/chapters, sources, syllabus map, **all user progress**, every Learn endpoint beyond the subject list, reader, block renderer |
| Notes | `notes.{notebooks, notes, recent_searches}`; typed notes, Tiptap editor, autosave + `version_conflict`, notebooks, tags, bulk, trash, purge CLI; `/search`, ⌘K | `note_sources`, other note kinds, handwritten pages, annotations, export, revision link, source-changed handling, note tools, notebook page |
| Revision | `revision.basic` feature key, `StubPage` | everything |
| Practice | `practice.{bookmarks, mistake_entries}` (the Mistake notebook data), study sessions in `planner` | a hook to turn mistakes into cards |
| Platform gaps found | **No file storage** (no S3/upload code), **no in-process event mechanism**, **no PDF generation**, no AI gateway (Phase 3 plan is a draft) | build in Phase 0 below |

Migrations are at `0011`; Phase 3 would also generate `0012`+. Whichever merges second renumbers (generated migrations are never hand-edited).

## 2. Design principles

1. **Vertical slices.** Each task ships API + web + tests for one capability.
2. **Honesty about content (D4, A9):** seeded lessons, notes and cards are labelled "Sample"; the Figma "Demo / Illustrative / Sample" strings stay labelled, never presented as real PYQs, real handwriting conversions or real ratings.
3. **Figma scaffolding is not product** (`99-roadmap.md` §6.5): ignore "Return to revision session", "Back to lesson" style prototype buttons where they only exist to hop between frames. Navigation uses normal breadcrumbs and Back.
4. **Completion is not recall.** Lesson completion, practice stats and revision stats are stored and shown separately (design copy: "Lesson completion and recall performance are tracked separately").
5. **AI seam, not AI dependency.** `CardSuggester`, `OcrProvider`, `NoteAssistant` are interfaces with deterministic default implementations; Phase 3's gateway later swaps in real implementations without touching callers.
6. **User isolation everywhere:** every user-owned row (cards, sessions, annotations, pages, progress) is filtered by `user.id`; each API task adds a user-B-gets-404 test.

## 3. Global constraints (same as Phase 2 plus these)

- Node 22 (`export PATH=$HOME/.local/node22/node_modules/node/bin:$HOME/.local/bin:$PATH`); tests `pnpm --filter @upsc/api test`, `pnpm --filter @upsc/web test`; typecheck both with `tsc --noEmit`.
- API prefix `/api/v1`; `AppError` envelope; zod `parse()`; UUIDv7 ids; `timestamptz` UTC; snake_case tables; migrations generated (`db:generate`), never edited after applied; must apply on PGlite and Postgres 18; new schemas added to `drizzle.config.ts` `schemaFilter` and the drop list in `apps/api/test/db.ts`.
- Unknown or not-yours resource → 404 `not_found`; version clash → 409 `version_conflict`; gated content → 402-style `entitlement_required` envelope **and the body is withheld by the API**, not hidden by the UI.
- Web: reuse `AppShell`, `components/ui/*`, tokens; server/client boundary rule (`server-client-boundary.test.ts` stays green); every page has loading, empty, error, offline-tolerant states; keyboard operable; 390 px responsive.
- **Time/day boundaries use the user's `timezone`** (`identity.users.timezone`, default `Asia/Kolkata`).
- **Out of scope everywhere** (control absent or disabled with "Coming with …"): offline reading/downloads (O7, Phase 9), live video upload/transcode pipeline, web clipper, DOCX export, note sharing/collaboration, notifications and reminders (Phase 7; a seam is left), Hindi, Mains answer writing/evaluation (Phase 4), Magazines and Acts content (Phase 7), Current Affairs (deferred), payments.

## 4. Screen map (what gets built, by Figma node)

**Notes (gaps)**
| Screen / dialog | Figma | Status after this plan |
|---|---|---|
| Notes overview (note-type labels, Notebook tools, Download notes) | `129:12554`, `132:13872`, empty `500:76344` | update existing |
| Notebook page | `500:76167` | new `/notes/notebooks/[id]` |
| Note editor (Add to revision, Ask AI, More, linked source, Save & add to revision, Download) | `500:76336` | update existing |
| Handwritten viewer (pages, zoom, Convert to text, Annotate page, Save page as revision, Page annotations, Download original/text) | `500:76338` | new `/notes/[id]/pages` |
| Dialogs: Upload notes, Scan preview, Upload error/saved, OCR review | `500:76683`–`76687` | new |
| Dialogs: Note tools, Move, Export, Note filters, Ask AI on note | `500:76688`, `76692`, `76704`, `76695`, `76696` | new |
| Dialogs: Source changed / unavailable | `500:76705`, `76703` | new |
| Dialogs already built: New note, Leave draft, Delete, Deleted note, Note saved/error, Autosave and drafts | `500:76682`, `76691`, `76693`, `76694`, `76689`, `76690`, `508:76694` | verify against Figma, small fixes only |
| Trash, Organize notes | `513:80361`, `513:80530` | verify (built in Phase 2) |
| Annotations: annotated reader, editor, delete, page annotations | `529:82837`–`529:82843` | new (reader + handwritten viewer + notes) |

**Revision**
| Screen / dialog | Figma |
|---|---|
| Overview (Today's review, Scheduled cards, filters, Mistake notebook row, Subject recall, Resume session) | `149:15678`, empty `500:76513`, Home widget `7:1681` |
| Recall session | `500:76340` |
| Session recap | `500:76342` |
| Revision queue (inside Learn) and session (inside Learn) | `479:74563`, `479:74565` (reuse the same screens with a lesson/module filter) |
| Trends | `513:80699` |
| Dialogs: Revision setup, Card editor, Cards saved, Revision filters, Revision schedule, Pause session, Source unavailable, Source changed | `500:76697`–`76703`, `76705` |

**Learn**
| Screen / dialog | Figma |
|---|---|
| Learn home (Continue learning, filter chips, subject cards with progress), New learner | `128:8481`, `486:75416` |
| Subject page: Overview / Modules / Grades / Resources tabs | `129:10876`, `130:14414`, `478:76398` |
| Topic modules | `478:76567` |
| Focus reader (+ Contents, Ask AI, More, Annotations, Study session bar, progress, Read/Watch, Select passage) | `478:76736` |
| Watch lesson, Video full screen | `478:76738`, `486:75391` |
| Lesson complete | `479:74551` |
| Module recap | `479:74553` |
| Topic PYQs, Mains connections, Related resources, Learning notes | `479:74555`–`74561` (+ `513:82727` mapping review) |
| Verification: Content status, Source details, Missing content | `513:82389`, `513:82558`, `513:82896` |
| Dialogs: Contents, Ask AI, Selected passage, Add to Notes, Note saved/error, Revision card, Revision saved, More options, Reader settings, Report issue/received, Video error/unavailable, Transcript, Discard changes, Loading lesson, Quick knowledge check, Check explanation, Share and download, Subject search (+empty), GS subject filter | `478:76740`–`76759`, `484:75352`, `484:75379`, `484:75388` |
| Progress components (subject, module, reader, video, zero, full; per-subject variants) | `483:75320`–`75332`, `485:*` |
| Offline: options, downloads, reader, problem, update, remove | `529:83183`–`83861` → **rendered disabled "Coming with offline reading" (Q6)** |

---

## 5. Architecture

Same modular monolith (Nest + Drizzle + Postgres, Next.js App Router).

**New API modules:** `storage` (file abstraction), `events` (in-process domain events), `revision`, `learn` (student read/progress; wraps existing `catalog`), `annotations` (shared by Notes and Learn), `exports` (PDF/Markdown renderers). **Extended:** `notes`, `catalog`, `practice` (emit events), `planner` (home widgets), `search` (OCR text, structured lessons), `billing` (feature keys), `seed`.

**New Postgres schemas:** `revision`, `learn` (user progress), plus new tables in `notes` and `catalog`.

### 5.1 Storage (`apps/api/src/storage`)
`StorageService` interface: `createUpload(userId, {purpose, mime, bytes}) → {key, uploadUrl}`, `putObject(key, buffer, mime)`, `signedUrl(key, ttl)`, `delete(key)`. Implementations: `SupabaseStorage` (default for the demo stack; private bucket `user-files`, signed URLs, 15 min TTL) and `LocalDiskStorage` (tests, local dev). Files table `storage.files(id, user_id, key, purpose['note_page'|'note_scan'|'export'], mime, bytes, sha256, created_at, deleted_at)`. Validation: allowed MIME (jpeg/png/heic/pdf), ≤ 10 MB per file, ≤ 30 pages per note, per-user quota `notes.handwriting.ocr` pages/month. Orphans (uploaded, never attached) purged after 24 h by the same purge CLI.

### 5.2 Domain events (`apps/api/src/events`)
A tiny typed wrapper over Nest `EventEmitter2` (no queue yet, D18). Events: `question.answered`, `note.saved`, `lesson.completed`, `revision.reviewed`, `revision.session_finished`. Handlers run in-process after the DB transaction commits; handler failures are logged and never fail the originating request; every handler is idempotent (keyed on source id) so a retry cannot double-create cards.

### 5.3 AI seam
```
CardSuggester.suggest(source: SourceRef, text: string): Promise<CardDraft[]>
OcrProvider.recognise(file: FileRef, page: number): Promise<{text: string; lines: {text; confidence}[]} | {failed: reason}>
NoteAssistant.run(action: 'summarise'|'explain'|'quiz'|'flashcards'|'mains_outline', note: NoteDoc): Promise<Block[]>
```
Defaults shipped here (no model, no network): `RuleCardSuggester` (heading + following paragraph → `qa`; each highlight mark → `cloze`; key-point lists → one `qa` per bullet; ≤ 10 drafts, deduped), `DemoOcrProvider` (always returns `{failed: 'demo_mode'}` so the real "Conversion failed → keep image, type it yourself" path is exercised; a seeded sample handwritten note carries pre-made converted text with low-confidence words for demoing the review screen, labelled "Sample"), `DisabledNoteAssistant` (Ask AI dialog opens the global panel with the note attached via the existing `useOpenAskAi(prefill)`; no extra endpoint). Phase 3 adds `GatewayCardSuggester`, `GatewayOcrProvider`, `GatewayNoteAssistant`; selected by `AI_MODE`.

---

## 6. Data model

All new tables use `newId()` UUIDv7 primary keys unless a composite key is stated. FKs to `identity.users` are `NOT NULL`. Indexes listed are required.

### 6.1 Notes additions (migration A)
- `notes.notes` add columns: `revision_enabled bool default false`, `source_summary jsonb null` (cached title/type of the first source for list rows), `page_count int default 0`. `kind` enum extended in TypeScript to `typed | handwritten | source_excerpt | ai_saved` (column is plain `text`, no DB check; add a CHECK in the migration so bad values cannot be stored).
- `notes.note_sources(id, note_id→notes, source_type['lesson'|'article'|'resource'|'legal'|'answer'|'feedback'|'web'|'ai'|'video'], source_id uuid null, anchor jsonb {blockId,start,end,second?}, quote text null, snapshot jsonb {title, publisher?, date?, textHash}, captured_at, status['ok'|'changed'|'unavailable'])`. `quote` is immutable after insert (enforced in the service and tested); one source ≥ 1,000 words rejected (copyright cap, spec 13 §12). Index `(note_id)`, unique `(note_id, source_type, source_id, anchor_hash)` to detect duplicate passage saves.
- `notes.note_pages(id, note_id→notes, page_no, original_file_id→storage.files, scan_file_id null, ocr_text text, ocr_confidence real null, low_conf_spans jsonb default '[]', status['uploaded'|'converted'|'confirmed'|'failed'|'image_only'], confirmed_at null)` unique `(note_id, page_no)`.
- `notes.annotations(id, user_id, doc_type['lesson'|'note'|'note_page'|'article'], doc_id, block_id text, start int, end int, quote text, color['yellow'|'green'|'blue'|'pink'], comment text null, created_at, deleted_at)`; indexes `(user_id, doc_type, doc_id)`, `(user_id, deleted_at)`. Anchored by block id + offsets + quote so edits that move text can re-anchor by searching for `quote`; failed re-anchor flags the annotation "moved" instead of dropping it.
- `notes.note_versions` is **not** built (spec marks it `[PROPOSED]`; the "Autosave and drafts" dialog is satisfied by existing autosave/conflict handling). Listed as follow-up.

### 6.2 Revision (`revision` schema, migration B)
- `cards(id, user_id, type['qa'|'cloze'|'mains_outline'|'current_affairs'|'mcq_from_mistake'|'note_recall'], front jsonb, back jsonb, source_ref jsonb null {type, id, anchor?}, source_snapshot jsonb null, syllabus_node_ids uuid[], tags text[], created_by['user'|'rule'|'ai'|'editor'], state['new'|'learning'|'review'|'relearning'|'suspended'|'archived'], created_at, updated_at, deleted_at)`. Front/back are small block JSON (≤ 2,000 chars each, one optional image later). Unique partial index `(user_id, source_ref_hash)` where `source_ref` not null and `deleted_at` is null prevents duplicate cards for the same passage/question (spec edge case).
- `card_schedule(card_id pk→cards, due_at timestamptz, stability real, difficulty real, interval_days real, ease real, reps int, lapses int, last_reviewed_at null, scheduler_version int)`; partial index `(due_at)` joined via card state, and `(user_id, due_at)` through a denormalised `user_id` column on `card_schedule`, partial where state in (`learning`,`review`,`relearning`).
- `review_logs(id, card_id, user_id, rated_at, rating['again'|'hard'|'good'|'easy'], time_ms, prev_state, next_state, prev_due_at, next_due_at, session_id null, client_seq int null)` unique `(session_id, card_id, client_seq)` so offline replays are idempotent.
- `revision_sessions(id, user_id, source['due'|'subject'|'notes'|'wrong_questions'|'bookmarked'|'lesson'|'module'], config jsonb {size, minutes, types[], subjectNodeId?, noteIds?, activityId?}, status['active'|'paused'|'finished'|'abandoned'], started_at, paused_at null, ended_at null, stats jsonb)`; paused sessions expire after 24 h (spec FR-11-21) by lazy check on read.
- `session_cards(session_id, card_id, ordinal, shown_at null, answered_at null, rating null)` pk `(session_id, card_id)`.
- `revision_prefs(user_id pk, daily_review_limit int default 30, new_limit int default 10, reminder_time time null)` (reminder is stored, delivery deferred to notifications phase).
- Decks table is **not** built (spec: optional). Subject recall uses `syllabus_node_ids` + the card's subject ancestor.

### 6.3 Learn (`catalog` extensions + `learn` schema, migration C)
`catalog` additions:
- `activities` add `unlock_after uuid[] default '{}'`, `entitlement_key text null`, `published_at timestamptz null`, `version int default 1`.
- `lessons` add `video jsonb null {kind['hls'|'mp4'|'embed'], url, durationSeconds, posterUrl?}`, `chapters jsonb default '[]'` (`[{title, second}]`), `transcript jsonb default '[]'` (`[{second, text}]`), `transcript_status['none'|'pending'|'ready']`, `learning_objective text`, `key_points jsonb default '[]'`, `suggested_cards jsonb default '[]'` (editor-curated, feeds "Add to revision"), `quick_checks jsonb default '[]'` (`[{id, afterBlockId, question, options[], correctIndex, explanation}]`), `verified_by`, `verified_at`, `version`.
- `content_sources(id, entity_type, entity_id, title, url, publisher, published_on, accessed_on, notes)`.
- `content_syllabus_map(entity_type, entity_id, syllabus_node_id, relevance['primary'|'secondary'], exam_use['prelims'|'mains'|'both'], status['suggested'|'confirmed'|'rejected'], confidence real, reviewed_by null)` pk `(entity_type, entity_id, syllabus_node_id)`.
- `subjects` add `grade_policy jsonb null` (reserved for Grades tab; see Q7).

`learn` schema (user progress; FKs to `identity.users` and `catalog.activities`):
- `lesson_progress(user_id, activity_id, status['not_started'|'in_progress'|'completed'], progress_pct int 0–100, last_section int, last_block_id text null, last_video_second int null, sections_seen int[], mode_used text[] ['read','watch'], started_at, completed_at null, time_spent_s int, completion_source['sections'|'manual'|'video'] null, updated_at)` pk `(user_id, activity_id)`; index `(user_id, status, updated_at desc)` drives "Continue learning".
- `check_attempts(user_id, activity_id, check_id, chosen_index, correct bool, answered_at)` pk `(user_id, activity_id, check_id)` (first attempt kept, later attempts update `chosen_index` but a `first_correct` flag is preserved).
- `content_reports(id, user_id, activity_id, block_id null, reason['wrong_info'|'typo'|'broken_media'|'mapping'|'other'], detail text, created_at, status['open'|'resolved'])` ("Report issue", "Report received").
- Module/subject progress are **computed by SQL aggregates** (required activities completed / required total), not materialised (demo scale); revisit with a materialised rollup if list queries exceed 100 ms on the seeded data (measure in Task L2).

### 6.4 Feature keys (add to `billing/feature-keys.ts`, default enabled/unlimited on the free plan; real tiers = O1)
`notes.handwriting.ocr`, `notes.export`, `ai.notes.assist`, `ai.flashcards.generate`, `ai.revision.grade`, `revision.analytics`, `ai.explain.passage`. Already present and reused: `revision.basic`, `notes.basic`, `learn.content.premium`, `notes.offline` (UI disabled), `study.session`.

---

## 7. API surface

### 7.1 Notes additions
`POST /notes/from-source` (source_type, source_id, anchor, quote, target note or new, notebook, tags) · `GET /notes/:id/sources` · `POST /notes/:id/sources/:sid/resolve` (`action: update|keep`) · `POST /notes/:id/revision` (add / remove; returns drafts or created cards) · `POST /notes/uploads` (presign/receive) · `POST /notes/handwritten` (create note with pages) · `GET /notes/:id/pages` · `POST /notes/:id/pages/:n/ocr` · `PUT /notes/:id/pages/:n/confirm` (text + confirmed spans) · `DELETE /notes/:id/pages/:n` · `GET /notes/:id/pages/:n/file?variant=original|scan` (signed redirect) · `GET /annotations?docType=&docId=` · `POST /annotations` · `PATCH /annotations/:id` · `DELETE /annotations/:id` · `GET /notes/:id/export?format=pdf|md` · `POST /notes/exports` (notebook / all → ZIP, built synchronously with a size cap in v1; async job deferred) · `POST /notes/:id/duplicate|move` (exist, verify) · `GET /notebooks/:id` (Notebook page data).
List query gains filters: `kind`, `source`, `hasHandwriting`, `inRevision`, `from`, `to` (Note filters dialog).

### 7.2 Revision
`GET /revision/overview` · `GET /revision/cards?state=&due=&type=&subject=&q=&cursor=` · `POST /revision/cards` · `PATCH /revision/cards/:id` · `DELETE /revision/cards/:id` · `POST /revision/cards/bulk` · `POST /revision/cards/:id/reschedule|suspend|bury|archive` · `POST /revision/from-source` (note | lesson | question | mistake; returns **drafts**, never schedules without confirm) · `POST /revision/cards/confirm` (accept drafts, with start date) · `POST /revision/sessions` (config → builds queue) · `GET /revision/sessions/:id` · `POST /revision/sessions/:id/answer` (card, rating, time, clientSeq; idempotent) · `POST /revision/sessions/:id/undo` (last rating) · `POST /revision/sessions/:id/pause|resume|finish` · `GET /revision/sessions/:id/recap` · `GET /revision/schedule?from=&to=` (14-day load) · `GET /revision/trends?range=` · `GET/PUT /revision/prefs`.

### 7.3 Learn (student)
`GET /learn/subjects?filter=in_progress|not_started|completed&gs=&q=` (extends existing; adds progress) · `GET /learn/continue` · `GET /learn/subjects/:slug` (outline: modules + activities + per-item status/lock + subject progress) · `GET /learn/modules/:id` · `GET /learn/activities/:id` (lesson payload; entitlement-checked; withholds body when gated; includes next/prev, contents outline, quick checks without answers) · `PUT /learn/activities/:id/progress` (section, block, pct, video second, timeSpent; idempotent, **max-wins** for pct and sections, throttled) · `POST /learn/activities/:id/complete` (idempotent; fires `lesson.completed` once even if read and watch both occurred) · `POST /learn/activities/:id/checks/:checkId/answer` (returns correctness + explanation) · `GET /learn/activities/:id/related` (verified-mapped PYQs, resources placeholder, my notes, mains prompt) · `GET /learn/recap/:moduleId` · `POST /learn/activities/:id/report` · `GET /syllabus/tree`.

### 7.4 Admin (`/admin/content`, role `content_editor`|`admin`, reuse existing admin guards)
CRUD for modules, activities, lessons (block JSON + video + chapters + transcript + quick checks + suggested cards + sources + syllabus map); `POST /admin/lessons/:id/publish|unpublish`; `POST /admin/import` (JSON package and Markdown with front-matter → draft lessons; validations FR-05-33: ≥ 1 syllabus mapping, duration, summary, ≥ 1 source); `GET /admin/content/status` (Content status: missing video, transcript pending, unmapped) and a list of content reports. Unlock-rule cycle validation on save.

---

## 8. Key algorithms and rules

**Scheduler (`revision/scheduler.ts`, pure, versioned `scheduler_version = 1`)** — SM-2-style with four grades (display labels Again/Hard/Good/Easy; copy aligned to Figma "Forgot / Partly / Remembered / Easy"). Day granularity in the user's timezone; no randomised fuzz (deterministic, fixture-testable).
- New card: Again → learning, due +10 min (re-queued in the same session); Hard → 1 day; Good → 1 day; Easy → 4 days.
- Review: Again → `relearning`, lapses+1, ease −0.20 (floor 1.3), interval reset to 1 day; Hard → interval×1.2, ease −0.15; Good → interval×ease; Easy → interval×ease×1.3, ease +0.15.
- Mistake cards (FR-11-13): wrong answers return after 1, 3, 7 days regardless of ease; guessed-but-correct starts at 1 day.
- Overdue ordering: by days overdue relative to interval (most overdue first), then exam proximity of topic if known, then age.
- Daily caps: 30 reviews, 10 new (prefs). Backlog > 2× cap → "catch-up" session spreads overdue over days. Undo last rating restores the previous schedule row from the log.
- Swappable for FSRS later (the `stability`/`difficulty` columns are reserved; `scheduler_version` keeps old logs replayable).

**Lesson progress and completion:** sections come from heading blocks (h2). Progress % = sections seen / total sections. Complete when ≥ 80% of sections seen **and** dwell ≥ `min(estMinutes×0.4, 3 min)`, or explicit "Mark complete" (required by FR-05-11). Reading and watching write into the same row (`mode_used`), so `lesson.completed` fires once (`INSERT … ON CONFLICT DO UPDATE … WHERE status <> 'completed'` returning rows decides who emits). Two devices: max-wins per section and pct.

**Locks:** an activity is locked when any id in `unlock_after` is not completed by the user; locked rows return `locked: {reason, requires:[{id,title}]}` and the lesson endpoint returns 423-style `locked` envelope, body withheld. Rule cycles rejected at admin save.

**Required-lesson percentage:** `completed required activities / total required activities` per module and per subject, counting only `published` activities. "Foundation complete" label = subject has `grade_policy.foundationModuleIds` all complete (Q7; otherwise just "Completed").

**Topic PYQs:** only questions whose `content_syllabus_map` row for that lesson's node is `confirmed` (acceptance criterion). Seed questions are labelled "Sample question", so the typical seeded state is "No verified question mapping" with the four Figma options (View subject PYQ bank, View Mains PYQs [disabled], Keep mapping pending, Report incorrect mapping).

**Source changed/unavailable (notes and cards):** compare stored `snapshot.textHash` with the live source hash on open (lessons now; articles when Current Affairs exists). Changed → dialog "Update from source / Keep as is"; Update replaces quote+snapshot (new `quote` row version recorded in `snapshot.previous` so nothing is lost); unavailable → keep snapshot, show the Figma state.

**Annotations re-anchoring:** try (blockId, start, end) match on `quote`; else search the block then the document for the quote; else mark `moved`.

**Export:** PDF via `pdf-lib` (server, no headless browser): title, tags, body blocks, source citations with exact quote, appended original pages for handwritten notes; Markdown from the doc JSON. Notebook/all-notes ZIP built synchronously up to 50 notes / 20 MB; larger returns 413 with "Export fewer notes" (async job + notifications link deferred). `notes.export` entitlement checked.

**Search:** `body_text` for handwritten notes = confirmed page text concatenated (so existing FTS covers handwriting); structured lesson blocks flattened into the lesson search text; annotations' quotes searchable later (not in v1).

---

## 9. Phased task list

Size key: S ≤ 1 day · M 2–3 days · L 1–2 weeks (one developer). Totals are rough: **≈ 12–14 weeks** solo. Each task ends with `commit` and tests green. Task IDs are used in the follow-ups doc.

### PHASE 0 — Foundations (≈ 3–4 days)
- **F1 (M) Storage + files.** `storage` module, `storage.files` table, Supabase and local implementations, upload/validation limits, orphan purge in `notes:purge`. Tests: MIME/size rejection, user-B 404, signed URL expiry (fake clock), local round trip.
- **F2 (S) Events + feature keys.** `EventEmitter2` wrapper, typed events, idempotent-handler helper, seven new feature keys + seeded plan rows, entitlement tests.
- **F3 (S) Migration set up.** Schemas `revision`, `learn`, `storage` in `drizzle.config.ts` and test drop list; empty modules registered; CI-less guard test that migrations apply on PGlite.

### PHASE 1 — Notes gaps, part 1 (sources, kinds, revision link, export) (≈ 1.5 weeks)
- **N1 (M) Note sources and kinds.** Migration A (sources, new columns, CHECK), `from-source` endpoint with exact-quote storage, duplicate-passage detection (offer "open existing"), 1,000-word cap, list rows show type label (Typed / Handwritten / Source linked) and `source_summary`. Web: type labels and "Source linked · Exact excerpt retained" in `NoteRow`; editor "Linked source" block with **Open original source**. Tests: quote immutable; user-B 404; cap; dup detection.
- **N2 (S) Source changed / unavailable.** Hash comparison endpoint + resolve action; the two dialogs (`500:76705`, `76703`). Lesson sources only for now.
- **N3 (M) Notebook page + overview polish.** `GET /notebooks/:id`, `/notes/notebooks/[id]` (`500:76167`), overview "Notebook tools" section, Note filters dialog (`500:76695`) wired to new list filters, Note tools menu (`500:76688`: duplicate, move, export, add to revision, ask AI, view source), Move dialog (`500:76692`) check, empty state (`500:76344`). Tests: filter combinations, notebook counts, user-B 404.
- **N4 (M) Export.** `exports` module: PDF + Markdown single note, ZIP notebook/all (sync, capped), `notes.export` entitlement, Export dialog (`500:76704`), "Download notes" on overview. Tests: PDF opens (magic bytes + text extract), Markdown round trip, cap → 413, entitlement 402, excludes trashed notes and other users' notes.
- **N5 (S) Ask AI from a note.** "Ask AI" button and dialog (`500:76696`) opening the global panel with the note attached (existing `useOpenAskAi`); `NoteAssistant` interface + disabled default (dialog shows "Connect an AI key" in demo; actions that need the gateway are marked Coming with AI). No new endpoint.
- **N6 (S) Editor parity.** Add to revision / Save & add to revision buttons (disabled with tooltip until Phase 2 task R7 lands, then enabled), Download note, "Use sample takeaway" is **not** built (it is Figma demo scaffolding), Autosave dialogs checked against `508:76694`.

### PHASE 2 — Revision (≈ 3–3.5 weeks)
- **R1 (M) Schema + scheduler.** Migration B, `scheduler.ts` pure function with fixture tests for each rating × state (≥ 40 cases), property test (due date never moves backward on Good/Easy; ease floor), IST day-boundary tests, undo, daily caps.
- **R2 (M) Cards API.** CRUD, bulk (suspend/archive/reschedule/bury/tag), state machine guard, unique source constraint, size limits, user isolation, entitlement `revision.basic`. Tests incl. duplicate source returns existing card.
- **R3 (M) Sessions API.** Build queue (due/custom), `answer` (idempotent by `client_seq`), pause/resume (24 h expiry), undo, finish, recap stats, `overview`, `schedule`. Tests: acceptance criterion (rate Good → reappears ≥ 1 day later, recap 1 reviewed, due count −1), offline replay out of order, concurrent answers, user-B 404, paused expiry.
- **R4 (M) Create from source.** `RuleCardSuggester`; `from-source` for note / lesson (`suggested_cards` + rules) / question / mistake → **drafts**; `confirm` schedules; `note.saved`+`lesson.completed` handlers record "add to revision" intent only (never silently create); `question.answered` handler creates/updates `mcq_from_mistake` cards for wrong (1/3/7 d) and guessed answers (small seam change in `practice/review.service.ts` + test). Backfill script for existing `mistake_entries`.
- **R5 (M) Overview web.** `/revision` (`149:15678`): Today's review, Scheduled cards, filter chips (Due today / Overdue / Upcoming / All; default Due today), Mistake notebook row (links to existing mistake notebook; counts), Subject recall, Resume session, Start review / Custom session / Filters / Upcoming schedule buttons; empty state (`500:76513`). Shows "Sample" labels on seeded cards.
- **R6 (M) Session web.** `/revision/session/[id]` (`500:76340`): prompt, optional typed answer box, Reveal answer, 4-way rating, keyboard (Space, 1–4, P), progress "1 of 3 · 0 reviewed", Pause dialog (`500:76702`), Open source (side panel; uses source unavailable/changed dialogs), Finish; recap `/revision/session/[id]/recap` (`500:76342`: counts, ratings, next due, "Review difficult items", planner task for weak topics [uses existing planner task create], Back to Revision, Return to source). Offline-tolerant: ratings queued in `localStorage` and replayed in order.
- **R7 (M) Dialogs + schedule.** Revision setup (`500:76697`), Card editor (`500:76698`) + Cards saved (`500:76699`), Revision filters (`500:76700`), Revision schedule dialog (`500:76701`; also `196:24696` planner view stays as is), Upcoming schedule view (14-day load). Enable the Notes **Add to revision** buttons (N6) and the Learn "Add to revision" hooks.
- **R8 (S) Trends.** `GET /revision/trends`: retention (% Good/Easy among mature cards ≥ 21 d interval), reviews/day, backlog, lapses, by subject; `/revision/trends` page (`513:80699`); `revision.analytics` entitlement; empty state for < 20 reviews ("Not enough data yet").
- **R9 (S) Integrations.** Home widget "Your revision queue" (`7:1681`) and the Home "Revision and feedback" card read `GET /revision/overview`; planner suggestion "Revision: N due" as a computed Home item (no stored task); `revision_prefs` UI in Settings (limits; reminder time stored, "Reminders arrive with notifications" note); events `revision.reviewed|session_finished` emitted for the future progress phase.
- **R10 (S) Seed + e2e.** ~30 sample cards over 4 subjects (labelled Sample, mixed states incl. overdue, one suspended, mistake cards from seeded mistakes), `scripts/e2e/revision.mjs`.

### PHASE 3 — Notes gaps, part 2 (handwritten, OCR, annotations) (≈ 2–2.5 weeks)
- **N7 (L) Handwritten notes.** `/notes/handwritten` creation: Upload dialog (`500:76683`) with drag/drop, camera capture (mobile web `capture` attribute), progress and Upload error (`500:76685`) with specific reasons; **Scan preview** (`500:76684`) client-side crop/rotate/brighten/reorder using canvas (no server image library; original is always kept); Upload saved (`500:76686`). Backend: pages, files, per-user page quota, HEIC accepted and stored, converted to JPEG for preview only if the browser cannot show HEIC (decision Q5). Tests: 30-page cap, 10 MB cap, MIME spoof (magic bytes), user-B 404, orphan purge.
- **N8 (M) OCR review.** `OcrProvider` + `DemoOcrProvider`; `POST …/ocr` records status; **OCR review dialog** (`500:76687`): original image beside editable text, low-confidence words highlighted (< 0.8) and requiring confirmation before "Save alongside original", Conversion failed → keep image-only and retry/type manually; confirmed text feeds `notes.body_text` so search finds handwriting. Seed one **sample** handwritten note with 3 pages and converted text with flagged words. Tests: unconfirmed low-confidence block prevents save; image and text both retained; search hit on converted words; quota 402.
- **N9 (M) Handwritten viewer.** `/notes/[id]/pages` (`500:76338`): previous/next page, zoom, Convert to text, Annotate page, Save page as revision (→ `note_recall` card draft), Page annotations list, Download original/text; "Return to revision session" only when arriving from a session (`?from=revision`).
- **N10 (L) Annotations.** `annotations` API + re-anchoring + shared `useAnnotations` hook; highlight (4 colours), underline-as-style, comment; Annotation editor, Delete annotation, Page annotations (`529:82837`–`82843`); wired into Learn reader (L5), note editor, handwritten viewer; "Learning notes" panel (`479:74561`) lists annotations + notes linked to a lesson. Tests: re-anchor after block edit, moved flag, user-B 404, soft delete.

### PHASE 4 — Learn (≈ 4.5–5 weeks)
- **L1 (M) Catalog + progress schema.** Migration C, extended zod block schema (`heading`, `paragraph` (rich: bold/italic/link), `list`, `table`, `callout`, `image`, `keyPoints`, `quote` (selectable passage), `question`, `footnote`/`source`) with stable `id` per block (backfilled for the 15 seeded lessons by a seed upgrade), block validator shared by seed/import/admin, feature gating field. Tests: schema accepts seeded lessons, rejects unknown types.
- **L2 (M) Student Learn API.** Subjects with progress and filters (`in_progress`, `not_started`, `completed`, `gs`, `q`), `continue`, subject outline with locks and per-item status, module, lesson payload (gated body withheld; quick checks without answers), progress PUT (idempotent, max-wins, throttled), complete (once-only event), check answer, recap, related, report. Tests: Section 2 → resume position, read+watch completes once, gated lesson body absent from JSON, locked activity returns locked envelope, user-B isolation, performance check of subjects list on seed data.
- **L3 (M) Learn home + subject page web.** `/learn` (`128:8481`, `486:75416`): Continue learning card, filter chips, Subject search dialog + empty (`484:75352`, `75379`), GS filter dialog (`484:75388`), subject cards with required-lesson progress and states, **New learner** path; `/learn/[slug]` (`478:76398`, `129:10876`, `130:14414`): tabs Overview / Modules / Grades / Resources, Resume next item, expand/collapse, module items with Read/Watch/Quiz/PYQs status and lock chips, right-rail progress; Topic modules (`478:76567`). Grades tab shows quiz-check results (Q7); Resources tab shows "Related resources arrive with Magazines & Acts" empty state. **Offline controls rendered disabled.**
- **L4 (L) Focus reader.** `/learn/lesson/[id]` (`478:76736`): block renderer (no raw HTML; table/callout/image/key points), Contents dialog (`478:76740`), progress bar (`483:75326`), Study session bar (reuse `components/study/SessionBar` + provider), Read/Watch toggle, Reader settings dialog (`478:76749`: text size, theme, width; persisted via existing appearance settings), More options, Share/download (`478:76759`: copy link; download lesson as PDF reusing N4 renderer), Report issue + received (`478:76750`, `76751`), Loading lesson (`478:76756`), Discard changes, 80% scroll + dwell tracking with 5 s debounce, Resume lands within one section (acceptance), "updated" banner when version changes mid-read.
- **L5 (M) Passage actions.** Selection toolbar: Select this passage → **Selected passage** dialog (`478:76742`) → **Add to Notes** (`478:76743`) using `from-source` (exact quote, lesson source, auto-suggested subject/topic from the lesson's syllabus node) → Note saved / error (`76744`, `76745`); Revision card dialog (`76746`) + saved (`76747`) → `from-source` drafts; Ask AI with passage (`76741`) via `useOpenAskAi`; annotations (N10); duplicate-passage "open existing". Tests (web): inert HTML, error toast, keyboard-only flow.
- **L6 (M) Video lessons.** Player component (native `<video>`; hls.js dynamically imported only for HLS URLs, Q3), `/learn/lesson/[id]?mode=watch` (`478:76738`) with Chapters, Transcript dialog (`478:76754` synced highlight, search), "Note at 04:32" (note source `video` with `anchor.second`), playback speed, full-screen (`486:75391`), Video error/unavailable states (`478:76752`, `76753`, plus "No playable asset" per `513:82389`), resume position via `last_video_second`. No upload/transcode in this plan: video is a URL on the lesson (Q3).
- **L7 (M) After-lesson screens.** Quick knowledge check + explanation dialogs (`478:76757`, `76758`; answers verified server-side, never sent to the client before answering), Lesson complete (`479:74551`: summary, next lesson, "Add to revision" toggle → R4 drafts → confirm, +1 day first review), Module recap (`479:74553`: required % plus separate Practice stats (from `practice` sessions on the module's syllabus nodes) and Revision stats (cards due/learned from R-module); CTAs Continue learning / Practise this module [opens practice builder pre-filtered] / Review notes / Revision due / Next module), Topic PYQs (`479:74555`) with mapping-review state (`513:82727`), Mains connections (`479:74557`: platform practice prompt + "Save argument to Notes"; Choose question / Upload / Model answers shown disabled "Coming with Mains"), Related resources (`479:74559`: honest empty state until Phase 7), Learning notes (`479:74561`), Revision queue/session inside Learn (`479:74563`, `74565`: reuse R5/R6 with `?activity=`/`?module=` filter), Source details and Missing content (`513:82558`, `82896`).
- **L8 (L) Admin authoring (minimum).** Admin APIs in §7.4 and screens in the existing admin console: module/activity/lesson CRUD with a JSON block editor + live preview (validated by the L1 schema), video/chapter/transcript fields, quick checks and suggested cards editor, source + syllabus mapping pickers, publish/unpublish, **JSON/Markdown bulk import**, Content status dashboard (`513:82389`) and the reports queue. A rich block editor, version diff/rollback, scheduled publish and AI auto-tagging are follow-ups (Q4).
- **L9 (S) Search + Home + Ask AI hooks.** Update `search` to index structured lessons (headings, paragraphs, key points) and show lock state; Home "Continue learning" card reads `GET /learn/continue`; Ask AI context for lessons (existing prefill hook).
- **L10 (S) Seed upgrade.** Seed: block ids, tables/callouts in 4+ lessons, quick checks in 6, suggested cards in 8, one video lesson with chapters + transcript (video URL from env, otherwise "No playable asset" state), unlock rules in one module, a `learn.content.premium`-gated lesson, confirmed syllabus map for two topics (so Topic PYQs shows both states), sample progress for the seeded demo student (Indian Polity 4/10 like Figma), all labelled sample.

### PHASE 5 — Ship (≈ 1 week)
- **S1 (M) End-to-end.** `scripts/e2e/phase-nrl.mjs` headless click-through: upload handwritten pages → review → search handwriting; save lesson passage → note → source-changed flow; add to revision → confirm cards → session → rate → recap → due count falls; lesson read + watch → complete once → recap; locked and gated lessons; export a note; user isolation checks across two accounts.
- **S2 (S) Docs + deploy.** `docs/demo/phase-nrl.md` runbook (migrations A–C, seed, `./scripts/deploy.sh` → `SMOKE OK`, e2e), extend `scripts/smoke.sh` (new routes return 401 unauthenticated; `/learn/subjects` still 200), follow-ups file, update `PROGRESS.md`, `99-roadmap.md` phases table, `DECISIONS.md` (D27–D31 from the answers below), `FRAME_INDEX.md` notes.
- **S3 (S) Verification pass.** Side-by-side screenshot comparison of every screen in §4 against Figma (the same compare done on 2026-12-19), recorded as a checklist in the follow-ups file; accessibility sweep (keyboard, labels, reduced motion, 390 px).

**Suggested build order and why:** F → Notes part 1 → Revision → Notes part 2 → Learn → Ship. Notes sources (N1) and Revision (R1–R4) must exist before Learn's passage and revision actions (L5, L7) can be real; handwriting/annotations (Phase 3) are independent of Learn except annotations in the reader (L4 consumes N10, so N10 lands before L4). Revision before Learn also means the module recap's "Revision stats" is real, not stubbed.

---

## 10. Testing strategy
- **API:** Jest + supertest on PGlite, one `*.e2e-spec.ts` per controller, plus pure unit specs (scheduler, block validation, re-anchoring, export renderers). Every user-owned route has a user-B 404 test. Idempotency tests for `answer`, `progress`, `complete`, event handlers.
- **Web:** Vitest + Testing Library per component; accessibility roles/labels asserted; inert-HTML tests for reader, editor, OCR text, annotations; keyboard shortcut tests for the session; server/client boundary test stays green.
- **Scripted e2e** (headless Chromium via Playwright against the live demo stack, same pattern as `scripts/e2e/phase*.mjs`).
- **No real AI/OCR in tests**; `DemoOcrProvider` and rule suggester are deterministic.
- Baseline today: 381 API and 642 web tests (2026-12-07); the plan must not reduce them.

## 11. Review focus (what the final reviewer checks first)
1. **Isolation:** another user cannot see or change cards, sessions, pages, annotations, progress, exports; storage signed URLs are per-file and short-lived.
2. **No double counting:** lesson completion fires once; a rating write is idempotent under retry; mistake cards never duplicate; events handlers are idempotent.
3. **Content withheld by the API:** gated or locked lesson bodies and quick-check answers are absent from JSON until allowed/answered.
4. **No fabricated content:** DemoOcr never invents handwriting text; seeded data is labelled Sample; Topic PYQs only show confirmed mappings.
5. **Data safety:** quotes immutable; trash/purge also deletes stored files; exports exclude other users' and trashed data; MIME verified by content, not extension.
6. **Scheduler correctness:** fixtures per grade, IST day boundary, undo, catch-up caps.

## 12. Risks
| Risk | Mitigation |
|---|---|
| Scope: ~90 designed frames across three modules | Happy path and key states first; dialogs table in §4 is the parity checklist tracked in follow-ups; offline, video pipeline and Mains links explicitly deferred |
| No storage/OCR/PDF infrastructure exists | Phase 0 builds storage; OCR hidden behind an interface; PDF via a pure-JS library |
| Phase 3 (AI) not built, but Notes/Revision/Learn mention AI | AI seam with deterministic defaults; AI buttons open the existing panel or show "Coming with AI" |
| Real lesson content not ready | Seeded sample lessons + admin import; every real-content dependency is a data load, not code |
| Migration number clash with Phase 3 | Generated migrations; renumber on rebase, never hand-edit applied files |
| Free-tier hosting limits (storage, request time for exports) | Per-user caps, size limits, sync export capped; async job in follow-ups |
| Video playback on free hosting | URL-based video only; HLS via hls.js; no transcode |

## 13. Open questions (I will build the stated default unless you say otherwise)

- **Q1 Priority/order.** Confirm the reordering of D16/D21 (Learn and Revision now, before Phase 3 AI) and the build order above. *Default: yes, in the order F → Notes 1 → Revision → Notes 2 → Learn → Ship.*
- **Q2 File storage for handwritten pages and exports.** Supabase Storage (already in the stack for auth) vs an S3-compatible bucket (Cloudflare R2). *Default: Supabase Storage, private bucket, behind the `StorageService` interface so it can move.* Needs you to create the bucket and give the service key for the API.
- **Q3 Video.** *Default: a lesson stores a video URL (MP4/HLS) and the app plays it; no upload or transcoding pipeline in this plan (that is the larger Phase 8 item).* Do you have a hosting choice (Mux, Cloudflare Stream, plain file)? Who supplies one sample video for the demo?
- **Q4 Admin authoring depth.** *Default: CRUD + JSON block editor with preview + JSON/Markdown import + content-status dashboard; no rich editor, no version diff/rollback, no scheduled publish, no AI auto-tagging.* Say if you need the rich editor now.
- **Q5 HEIC photos (iPhone).** *Default: accept and store; preview converts in the browser where supported (Safari), otherwise ask the user to upload JPEG/PNG.* Server-side conversion needs a native library; skipped.
- **Q6 Offline reading.** *Default: all offline controls shown disabled with "Coming with offline reading" (O7 and Phase 9).*
- **Q7 Learn "Grades" tab and "Foundation complete".** *Default: Grades shows quick-check results per module; "Foundation complete" appears when all modules flagged `foundation` in the subject's `grade_policy` are complete; otherwise plain "Completed".* Real quizzes/assignments are separate activity types not built here.
- **Q8 Spaced-repetition algorithm.** *Default: the SM-2-style scheduler in §8 (simple, deterministic, testable) with `scheduler_version` and reserved FSRS columns so a switch later is possible.* The spec prefers FSRS; confirm this simplification for v1.
- **Q9 Review limits.** *Default: 30 reviews/day, 10 new/day (editable in Settings).*
- **Q10 Handwriting OCR in the demo.** *Default: the demo has no OCR engine, so uploads end in the "Conversion failed → keep the image, type the text yourself" path, and a seeded sample note demonstrates the review screen.* Real OCR arrives with the Phase 3 gateway (vision model) or a separate OCR vendor; tell me if you want a specific vendor now.
- **Q11 Entitlement tiers (O1).** *Default: all new keys enabled and unlimited on the free plan; per-month OCR page quota set to 100 so the quota path is exercised.*
- **Q12 Who loads the real lessons?** The plan builds the authoring/import path; loading actual content, verification status and sources is your team's job (D5). Confirm that the sample lessons stay labelled "Sample" until real ones are published.

## 14. Self-review notes (author)
- The largest uncertainties are N7/N8 (browser image handling, storage) and L4/L6 (reader and video behaviour on real devices). Both have a spike at the start of their task: a throwaway page proving upload → preview and HLS playback on the live stack before building the rest.
- Figma scaffolding was ignored on purpose: "Use sample takeaway", "Return to revision session", the screen-hopping buttons. If any of these are real product features, tell me and I will add them.
- Only 10 of ~90 frames were opened side by side with the code; the remaining dialogs are planned from the specs' node references (`docs/specs/05`, `11`, `13`). Task S3 re-checks every frame, and each UI task opens its own frames before building (the design-to-code step), which may refine the task details above.
