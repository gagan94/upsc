# Phase 2 (revised) — Notes & Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status: DRAFT for owner approval (2026-12-08). No product code until the owner approves this plan** (project rule in `CLAUDE.md`).
>
> **Scope change:** on 2026-12-08 the owner chose to **skip Current Affairs** and build the rest of Phase 2 first. The full Current Affairs plan stays in `2026-12-07-phase-2-current-affairs-and-notes.md` as the deferred plan for that part; this plan replaces it for now. Tasks 1, 8, 10, 17, 18, 19 of the old plan are reused here, trimmed.

**Goal:** A student keeps their own notes: creates typed notes in subject notebooks, writes with a rich-text editor that autosaves and protects against overwriting, tags and filters them, deletes to a trash and restores. A search box (⌘K) finds the student's own notes, lessons and practice questions in one place. All of it runs on the existing demo stack with seeded sample notes.

**Architecture:** Same modular monolith. One new Postgres schema `notes` (FKs only to `identity.users` and `catalog.syllabus_nodes`), a `notes` Nest module and a `search` module that reads `notes`, `catalog` and `practice`. Search is Postgres full-text search (D18: no new infrastructure). The note body is one validated JSON document (`NoteDoc`) and a derived plain-text column that search reads. Web: Next.js App Router pages `/notes`, `/notes/[id]`, `/notes/trash`, `/search`, calling the API through `serverApi` (server components) and `apiFetch` (client components).

**Tech Stack:** unchanged (Node 22, pnpm 9, NestJS 10, Drizzle + `drizzle-kit generate`, PGlite in tests, Jest + supertest, Next.js 15, Tailwind v4 tokens, Vitest + Testing Library, `zod`). One new web dependency: Tiptap (`@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-highlight`) for the editor (open question Q1). No new API dependency.

**Specs:** `docs/specs/13-notes.md` (§5 FR-13-01/02/04/05/20/21/22, §6 tables, §13 acceptance; not handwriting, offline, annotations, export, AI, sources), `04-notifications-search.md` (§5 search FR-04-20…27 subset; not notifications), `03-subscriptions-entitlements.md` (mechanism), `20-data-model.md`. Roadmap `docs/specs/99-roadmap.md` §2 Phase 2. Reference code and conventions: Phase 1 plan `docs/superpowers/plans/2026-10-30-phase-1-plan-and-practise.md`, Phase 6 plan `docs/superpowers/plans/2026-11-28-phase-6-mentorship.md`; code in `apps/api/src/{planner,practice,mentorship,admin,seed,common}`, `apps/web/src/{lib,components,app}`; leftovers `docs/superpowers/phase-{1,6}-followups.md`.

## Global Constraints
- **Run every command with Node 22:** `export PATH=$HOME/.local/node22/node_modules/node/bin:$HOME/.local/bin:$PATH`. API tests `pnpm --filter @upsc/api test`; web tests `pnpm --filter @upsc/web test`; typecheck `pnpm --filter @upsc/api exec tsc --noEmit` and `pnpm --filter @upsc/web exec tsc --noEmit`.
- API prefix `/api/v1`; errors `{"error":{"code","message",...}}` via `AppError`; validation failures 400 `validation_failed` via `parse()` (`common/validation.ts`); unknown or not-yours resource 404 `not_found` (never 403, never leaking existence); version clash 409 `version_conflict`.
- Ids `newId()` (UUIDv7); timestamps `timestamptz` UTC; snake_case tables, camelCase Drizzle fields; migrations generated with `pnpm --filter @upsc/api db:generate`, never edited after applied; must apply on PGlite and Postgres 18. Add `notes` to `drizzle.config.ts` `schemaFilter` and to the drop list in `apps/api/test/db.ts`. Full-text indexes are `to_tsvector('english', …)` expression GIN indexes in the generated SQL; Task 1 proves they work on PGlite.
- **User isolation:** every query on user-owned rows (notebooks, notes, recent searches) filters by the caller's `user.id`; each API task adds a test that user B gets 404 on user A's row. **Search never returns another user's notes.**
- **Roles:** student endpoints need `AuthGuard` only. No admin screens in this phase.
- **Note model rules:** body is one Tiptap-compatible JSON doc validated by zod (node types limited to paragraph, heading, bulletList, orderedList, listItem, blockquote, text; marks bold/italic/highlight; ≤ 200,000 characters). `body_text` is derived server-side from the doc on every write; clients never send it. `PATCH /notes/:id` requires the client's `version`; a stale version → 409 `version_conflict` returning the current note, nothing overwritten; a PATCH that changes nothing does not bump the version. A note belongs to exactly one notebook; ≤ 10 tags of ≤ 30 characters.
- **Trash:** delete sets `deleted_at`; restore clears it (restoring into a deleted notebook moves the note to **Unfiled**); notes deleted more than 30 days ago are purged lazily when the trash list loads and by `pnpm --filter @upsc/api notes:purge` (no job runner yet, D18).
- **Search rules:** query 2–100 characters; results are permission-filtered (own notes only); lessons that are locked are shown with their lock state, not hidden; **a question result shows the stem only, never the answer, options' correctness or explanation**; sample questions keep their "Sample question" label (Phase 1 honesty rule).
- **Honesty about content (D4):** every seeded note is plain sample text written for the demo and tagged `sample`; no seeded note claims to be from a real source.
- **Entitlements:** add feature key `notes.basic` (enabled, unlimited on the free plan; real tiers = O1), enforced with `@RequiresEntitlement('notes.basic')` on `POST /notes`. Search needs no entitlement.
- **Web:** reuse tokens/components (`AppShell`, `StubPage`, `ErrorPanel`, `components/ui/{Button,Field,Select,Chips,Tabs,Banner,Modal,Skeleton}`). **Server/client boundary:** constants and helpers used by server pages live in neutral modules (no `"use client"`), never exported from client components; `src/lib/server-client-boundary.test.ts` must stay green. Every page has loading-safe, empty and error states; controls keyboard operable and labelled; responsive to 390 px.
- **Out of scope** (not built; controls are absent or disabled with "Coming with …"): **everything in Current Affairs** (feed, ingestion, reader, digests, saving passages from articles, News search tab, Home widget) — deferred plan; note kinds other than `typed` and the `note_sources` table (arrive with Current Affairs/Learn); handwritten upload/OCR, offline, annotations, version history, export, Ask AI on a note, add to revision, web clipper, note sharing, notifications, forum/resources/Acts search, semantic search, typo tolerance, "Save to notes" from lessons (Learn, Phase 8).

## Review Focus
1. **Isolation:** user B cannot read, patch, delete, restore, duplicate, bulk-edit or search user A's notes (404, and zero search hits even for a word only A's note contains) (Tasks 2, 3).
2. **No lost writes:** two saves of the same version → exactly one 200 and one 409 with the current note; an unchanged autosave never bumps the version; the editor never silently overwrites on conflict (Tasks 2, 6).
3. **Trash rules:** a note deleted 31 days ago is purged on the next trash load, one deleted 29 days ago is kept; restore into a deleted notebook lands in Unfiled; permanent delete only works from trash (Task 2).
4. **Search leakage:** question results contain no answer, correctness or explanation fields (assert on the serialised JSON); deleted notes are not searchable; 1-character query → 400 (Task 3).
5. **Editor safety:** pasted or loaded HTML-like text is rendered as text, never injected; a doc with an unknown node type is rejected by the API (Tasks 2, 6).

## File Structure
```
apps/api/
  drizzle/0011_*.sql                       # generated (Task 1)
  seed-data/notes-samples.json             # Task 4
  src/db/schema/notes.ts                   # Task 1 (+ export in schema/index.ts)
  src/notes/{notes.module.ts, doc.ts, notebooks.service.ts, notes.service.ts,
    notes.controller.ts, trash.ts, purge.cli.ts}  + *.spec.ts / *.e2e-spec.ts beside each
  src/search/{search.module.ts, search.service.ts, search.controller.ts, search.e2e-spec.ts}
  src/seed/{seed-notes.ts, seed-notes.spec.ts}
apps/web/src/
  lib/{notes-views.ts, search-format.ts, types.ts additions}
  components/{notes/…, search/…}
  app/(app)/notes/{page.tsx, [id]/page.tsx, trash/page.tsx} ; app/(app)/search/page.tsx
scripts/e2e/phase2.mjs ; docs/demo/phase-2.md ; docs/superpowers/phase-2-followups.md
```

---

## PART A — API

### Task 1: Foundations (schema, feature key, empty modules)

**Files:**
- Create: `apps/api/src/db/schema/notes.ts`, generated migration `drizzle/0011_*.sql`, `apps/api/src/notes/notes.module.ts` and `apps/api/src/search/search.module.ts` (empty, registered in `app.module.ts`), `apps/api/src/notes/schema.spec.ts`
- Modify: `schema/index.ts`, `drizzle.config.ts`, `test/db.ts`, `billing/feature-keys.ts`, `seed/seed-billing.ts` (+ spec)

**Interfaces:**
- Schema `notes` (ids uuid pk):
  - `notebooks(id, user_id→identity.users, name, syllabus_node_id null→catalog.syllabus_nodes, kind ['subject','custom','system'], position int, created_at)` unique `(user_id, name)`.
  - `notes(id, user_id→users, notebook_id→notebooks, kind text ['typed'] default 'typed', title, body_doc jsonb $type<NoteDoc>, body_text text default '', syllabus_node_id null, tags text[] default '{}', pinned bool default false, version int default 1, created_at, updated_at, deleted_at null)`; indexes `(user_id, updated_at desc)`, `(user_id, notebook_id)`, `(user_id, deleted_at)`, GIN `to_tsvector('english', title || ' ' || body_text)`.
  - `recent_searches(user_id→users, q text, created_at)` pk `(user_id, q)`.
- Exports type `NoteDoc` (`{ type: 'doc'; content: NoteNode[] }`). Feature key `notes.basic` enabled/unlimited on the free plan.

- [ ] **Step 1: Write failing tests.** Schema spec (`createTestDb`): duplicate notebook name for one user throws, the same name for another user is fine; a note defaults to `version 1`, `tags []`; the FTS expression query `to_tsvector('english', title) @@ websearch_to_tsquery('english','federalism')` finds an inserted row (proves FTS on PGlite). seed-billing spec: free plan has `notes.basic`.
- [ ] **Step 2: Run** `pnpm --filter @upsc/api test -- schema seed-billing` → FAIL.
- [ ] **Step 3: Implement** the schema, exports, key, empty modules; run `pnpm --filter @upsc/api db:generate` and commit the SQL.
- [ ] **Step 4: Run** the full API suite and `tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(api): notes schema and notes.basic feature key`.

### Task 2: Notebooks, notes CRUD, versions, trash

**Files:** Create `apps/api/src/notes/{doc.ts,doc.spec.ts,notebooks.service.ts,notes.service.ts,notes.controller.ts,notes.e2e-spec.ts,trash.ts,purge.cli.ts}`; modify `notes.module.ts`, `apps/api/package.json` (`notes:purge` script).

**Interfaces:**
- `doc.ts`: zod `noteDocSchema`; `docToText(doc): string`; `emptyDoc()`.
- Notebooks (`AuthGuard`): created lazily on the first `GET /notebooks` per user — one `subject` notebook per Prelims subject node (the six level-3 nodes under `prelims-gs-1`: Indian Polity, History, Geography, Economy, Environment, Science & Technology), plus `system` notebooks **Mains enrichment** and **Unfiled** (idempotent via the unique `(user_id, name)`). `GET /notebooks` → `{ notebooks: { id, name, kind, syllabusNodeId, noteCount }[] }` (live notes only); `POST /notebooks` `{ name (1–60) }` → 201 custom (duplicate name 409 `conflict`); `PATCH`/`DELETE /notebooks/:id` only for `custom` (delete moves its notes to Unfiled); system/subject notebooks → 409 `conflict`.
- Notes (`AuthGuard`): `POST /notes` `{ title?, notebookId?, syllabusNodeId?, tags?, doc? }` (`@RequiresEntitlement('notes.basic')`; defaults: title "Untitled note", Unfiled, empty doc) → 201 `{ note }`; `GET /notes?notebook=&subject=&tag=&q=&sort=updated|created|title&deleted=true&cursor=&limit=` → `{ notes: NoteCard[], nextCursor }` with `NoteCard = { id, title, notebook: { id, name }, syllabusNodeId, tags, snippet, pinned, updatedAt }` (`q` = FTS over title + `body_text`, snippet via `ts_headline` with `<<` `>>` markers, never HTML); `GET /notes/:id` → `{ note: NoteDetail }` (adds `doc`, `version`, `createdAt`); `PATCH /notes/:id` `{ version, title?, doc?, tags?, notebookId?, syllabusNodeId?, pinned? }` → 200 `{ note }`; `DELETE /notes/:id` → 204 (soft); `POST /notes/:id/restore` → `{ note }`; `DELETE /notes/:id/permanent` (trash only, else 409); `POST /notes/:id/duplicate` → 201 (title "Copy of …", same notebook); `POST /notes/bulk` `{ ids (≤ 50), action: 'move'|'tag'|'delete', notebookId?, tag? }` → `{ updated: number }` — all-or-nothing: any id not owned by the caller → 404 and nothing changes.
- Trash: `GET /notes?deleted=true` first runs `purgeExpired(userId, now)` (notes with `deleted_at < now − 30 days`); `purge.cli.ts` purges for all users.

- [ ] **Step 1: Write failing tests.** `doc.spec`: allowed nodes pass, an unknown node type and a 200,001-character doc fail, `docToText` flattens headings, lists and marks. E2E: first `GET /notebooks` creates the 6 subject + 2 system notebooks and a second call creates none; `POST /notes` defaults to Unfiled; PATCH with the right version → version 2, a PATCH with identical content → version unchanged; two PATCHes with version 1 → one 200 and one 409 whose body has `current`; `body_text` follows the doc and `q` finds new words and not removed ones; delete → gone from the list, present under `deleted=true`; restore returns it; restore into a deleted custom notebook lands in Unfiled; a note deleted 31 days ago (db backdated) is purged by the next `deleted=true` call, a 29-day one is kept; `permanent` on a live note → 409; deleting a custom notebook moves its notes to Unfiled; bulk move/tag/delete work and a foreign id fails the whole call with 404; duplicate copies the doc; user B gets 404 on user A's note across GET/PATCH/DELETE/restore/duplicate/permanent; 11 tags → 400; `notes.basic` disabled → 403 on create; `q` snippet contains markers and no `<`.
- [ ] **Step 2–4:** FAIL → implement → full suite + tsc PASS. **Step 5: Commit** `feat(api): notebooks, notes with version conflicts, and trash`.

### Task 3: Global search (notes, lessons, questions)

**Files:** Create `apps/api/src/search/{search.service.ts,search.controller.ts,search.e2e-spec.ts}`; modify `search.module.ts`.

**Interfaces:**
- `GET /search?q=&type=all|notes|lessons|questions&cursor=&limit=` (`AuthGuard`) → `{ results: SearchResult[], counts: { notes, lessons, questions }, nextCursor, suggestions: string[] }`; `SearchResult = { type: 'note'|'lesson'|'question', id, title, context, snippet, href, locked?: boolean, isSample?: boolean }`. Sources: **notes** (caller's live notes: title + `body_text`; context "Note · <notebook>"; href `/notes/<id>`), **lessons** (published `catalog` lessons/activities by title and summary text the Phase 0 seed provides; context "Lesson · <subject>"; `locked` from the entitlement key; href as the existing lesson route), **questions** (published practice questions' stems; context "Question · Sample question" for `platform_sample`; href `/prelims`; **no answer fields**). Each type is its own FTS query (`websearch_to_tsquery('english', q)`, `ts_rank`); `type=all` returns the top 5 per type plus `counts`; a single type paginates by keyset (limit default 20, max 50). `q` 2–100 chars else 400. `suggestions` is filled only when there are no results (up to 3: the caller's latest recent searches, then Prelims subject titles).
- `GET /search/recent` → `{ recent: string[] }` (latest 10); `DELETE /search/recent` → 204; a `GET /search` with ≥ 1 result upserts the query into `recent_searches` (keep 10 per user).

- [ ] **Step 1: Write failing e2e tests:** one shared word across a note, a lesson and a question returns three typed results with the right hrefs and matching `counts`; **user B's notes never appear for user A** (a word only in A's note; B searching it gets none, A gets one); a trashed note is not found; a question result's serialised JSON has no `correctOption`, `explanation`, `optionReasoning`, `misconception`; an unpublished/draft question is absent; `type=notes` paginates disjointly; a note found by title only and by body only; `q` of 1 char → 400, 101 chars → 400; recent searches dedupe, cap at 10, and clear; no-result query returns 200 with `suggestions`; unauthenticated → 401.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(api): global search across notes, lessons and questions`.

### Task 4: Seed data — sample notes

**Files:** Create `apps/api/seed-data/notes-samples.json`, `apps/api/src/seed/{seed-notes.ts,seed-notes.spec.ts}`; modify `seed/run-seed.ts` (`SEEDERS`, `SeedReport` counts), `seed/run-seed.spec.ts`, `scripts/smoke.sh`.

**Interfaces / content:**
- `seedNotes(db, ctx)` for `student@example.com` only, after catalog and identity: notebooks created through the same service function as the lazy path; **6 sample notes**, all tagged `sample`, ids from `seedId('note', slug)`, `updated_at` spread over the last two weeks relative to `ctx.now`:
  1. "Federalism — my notes" (Indian Polity; heading, bullets on Articles 245–263 themes in my own words, one highlight mark; tags `polity`, `federalism`)
  2. "Fundamental Rights checklist" (Indian Polity; numbered list of Articles 12–35 groups)
  3. "Monsoon basics" (Geography; paragraphs + bullets)
  4. "Environment — conventions to revise" (Environment; bullets, tag `revision`)
  5. "Essay structure ideas" (Mains enrichment; paragraphs)
  6. "Old scratch note" (Unfiled; **in trash**, deleted 3 days ago, to demo restore)
  Text is original, covers settled facts only, and invents no figures or news. Idempotent (`onConflictDoUpdate` by id, never overwriting a note the student has edited: skip rows whose `version > 1`). No notes for other demo users.
- `SeedReport` gains `notes` and `notebooks` counts computed from deterministic ids, like Phase 1/6.

- [ ] **Step 1: Write failing tests:** after `runSeed` twice with a pinned `now`, `notes: 6`, `notebooks: 8`, unchanged on the second run; the trashed note has `deleted_at` 3 days before `now`; every seeded doc passes `noteDocSchema`; a student-edited note (version 2) keeps its edit after a re-seed; `GET /search?q=federalism` as the student finds note 1 and as `student2@example.com` finds nothing from it; `scripts/smoke.sh` adds `GET /notes` → 401 and `GET /search?q=ab` → 401 without a token.
- [ ] **Step 2–4:** FAIL → implement → full API suite + tsc PASS. **Step 5: Commit** `feat(api): seed sample notes and notebooks`.

---

## PART B — Web

All web tasks: add types to `apps/web/src/lib/types.ts` (`NoteCard`, `NoteDetail`, `NoteDoc`, `Notebook`, `SearchResult`); tests are Vitest + Testing Library beside the component (mock `apiFetch`/`serverApi` like Phase 1/6); each task ends with the web suite + `tsc` green and `server-client-boundary.test.ts` passing.

### Task 5: Notes overview, notebooks, filters, trash

**Files:** Create `lib/notes-views.ts` (neutral), `components/notes/{NotesOverview.tsx,NoteList.tsx,NoteRow.tsx,NotebookRail.tsx,NoteFilters.tsx,NewNoteDialog.tsx,MoveNoteDialog.tsx,DeleteNoteDialog.tsx,TrashList.tsx,BulkBar.tsx,HighlightedSnippet.tsx}`, `app/(app)/notes/page.tsx` (replaces the stub; server page reading `?notebook=&tag=&q=&sort=`), `app/(app)/notes/trash/page.tsx`, tests.

**Behaviour** (Figma `129:12554`, `132:13872`, `500:76167`, `500:76344`, dialogs `500:76682`, `500:76692`–`500:76695`, `513:80361`, `513:80530`): header with **New note**, search-notes input (`q`) and **Filters**; a "Continue editing" card (most recently updated live note); the list with notebook name, tags, snippet and updated time; notebooks rail with counts and "New notebook"; filters (notebook, subject, tag, sort) kept in the URL; multi-select bulk bar (move, tag, delete); **Delete** → toast "Note deleted · Undo" (Undo restores); **Trash** page with Restore, Delete forever (confirm) and the "kept for 30 days" notice; empty state (`500:76344`) with a New note button. `HighlightedSnippet` renders API snippets by splitting on the `<<`/`>>` markers into `<mark>` elements — never as HTML. Handwritten upload, Download notes, Ask AI and Add to revision are **not rendered**.

- [ ] **Step 1: Write failing tests:** snippet markers become `<mark>` and a `<script>` in the text stays inert; filters round-trip through the URL; New note posts `{title, notebookId}` and routes to the editor; delete shows Undo and Undo calls restore; trash lists, restores and permanently deletes after a confirm; bulk move posts `{ids, action:'move', notebookId}`; empty and error states; boundary test.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): notes overview, notebooks and trash`.

### Task 6: Note editor with autosave and conflict handling

**Files:** Create `components/notes/{NoteEditor.tsx,EditorToolbar.tsx,useNoteAutosave.ts,ConflictBanner.tsx,LeaveDraftDialog.tsx,TagInput.tsx}`, `app/(app)/notes/[id]/page.tsx`, tests; add the Tiptap packages to `apps/web/package.json` and the lockfile.

**Behaviour** (Figma `500:76336`, `500:76689`–`500:76691`, `508:76694`): Back link; editable title; toolbar **Heading · Bullet list · Numbered list · Quote · Bold · Italic · Highlight** (Tiptap StarterKit + Highlight; the doc JSON must satisfy the API's `noteDocSchema`); notebook select, subject select (syllabus nodes), tag input (≤ 10); **autosave** 3 s after the last change and on blur via `PATCH /notes/:id` with the held `version`, status text "Autosave on · Saved / Saving… / Not saved — retrying"; a failed save keeps the draft in `localStorage` keyed by note id and offers Retry; **LeaveDraftDialog** (`beforeunload` and in-app navigation) while unsynced; on 409 `version_conflict` the **ConflictBanner** ("This note changed elsewhere") offers **Keep my version as a copy** (`POST /notes` with the local doc, title "… (conflict copy)") and **Load latest**. A **More** menu has Duplicate, Move, Delete (→ trash). No version history, Ask AI, export, handwriting or add-to-revision.

- [ ] **Step 1: Write failing tests:** typing causes exactly one debounced PATCH carrying the current version and the held version updates from the response; an unchanged doc sends nothing; a failed save shows the retry state and writes `localStorage`; 409 shows the banner and both actions work (copy posts a new note, load replaces doc and version); leaving with an unsynced draft opens the dialog; an 11th tag is refused; content like `<img src=x onerror=alert(1)>` renders as text; Delete routes to the notes list with the Undo toast; boundary test.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): note editor with autosave and conflict handling`.

### Task 7: Search page and ⌘K palette

**Files:** Create `lib/search-format.ts` (neutral), `components/search/{SearchPalette.tsx,SearchResults.tsx,ResultRow.tsx,EmptySearch.tsx,RecentSearches.tsx}`, `app/(app)/search/page.tsx`; modify `components/TopBar.tsx` (the read-only box opens the palette; Enter routes to `/search?q=`) and its tests.

**Behaviour** (Figma `513:80023`, `513:80192`): the TopBar box, **⌘K / Ctrl+K**, and `/` (when no input is focused) open a palette: type to search (250 ms debounce, `GET /search?type=all`), results grouped by type, arrow keys + Enter open a result, Esc closes and returns focus; recent searches (with Clear) when the box is empty. The page `/search?q=&type=` has tabs **All · Lessons · Notes · Questions**, with counts and, disabled, **News** and **Forum** ("Coming soon"); each row shows a type chip, title, snippet (markers → `<mark>`), context line, **Open**, a lock chip for locked lessons and a "Sample" badge for sample questions. Empty state (`513:80192`): spelling tips, broader-terms hint, the API's `suggestions`, **Browse syllabus** (link to Learn) and **Ask AI about "x"** (opens the existing Ask AI panel with the text pre-filled; the panel is still a stub until Phase 3).

- [ ] **Step 1: Write failing tests:** ⌘K and Ctrl+K open the palette, Esc closes it and restores focus; typing debounces to one request; arrow + Enter navigates to the result `href`; the Notes tab re-requests with `type=notes`; empty state shows suggestions and Ask AI calls the panel opener with the query; recent searches list and clear; a 400 for a 1-character query shows a hint, not an error panel; roles `combobox`/`listbox`/`option` present; a result snippet containing `<script>` stays inert.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): global search page and command palette`.

---

## PART C — Ship

### Task 8: End-to-end script, runbook, deploy, live verification

**Files:** Create `scripts/e2e/phase2.mjs` (Playwright, run by hand like `phase1.mjs`/`phase6.mjs`; add a Phase 2 section to `scripts/e2e/README.md`), `docs/demo/phase-2.md`, `docs/superpowers/phase-2-followups.md`. Modify `docs/specs/PROGRESS.md`, `docs/specs/99-roadmap.md` (Phase 2 row: Notes & Search done, Current Affairs deferred), `scripts/smoke.sh`.

- [ ] **Step 1: Write `phase2.mjs`:** as `student@example.com` open Notes → see the 6 sample notes in their notebooks → create a new note, type, and watch "Autosave on · Saved" → reload and see the text persisted → edit tags and move it to another notebook → delete it, Undo, delete again, open Trash and restore → search "federalism" with ⌘K, open the result → search a word that exists only in a lesson and in a question (no answers shown) → search nonsense and see the empty state with Ask AI. As `student2@example.com`: the first student's note URL shows an error page and searching "federalism" returns no notes. Conflict check: open the same note in two tabs, save in both, see the banner in the second. Fail on any console error or unexpected 4xx/5xx (same `expect` rules as Phase 1).
- [ ] **Step 2:** Run both full suites and both `tsc` checks green. Apply the migration and seed to the real Neon/Supabase (`pnpm --filter @upsc/api db:migrate`, then the seed CLI), run `./scripts/deploy.sh` → must end with `SMOKE OK`.
- [ ] **Step 3:** Run `phase2.mjs` against the live Vercel URL; fix findings (new commits, redeploy) until it passes twice in a row.
- [ ] **Step 4:** Visual check of the notes overview, editor, trash and search palette against the Figma nodes in Tasks 5–7 (record intentional differences in `phase-2-followups.md`).
- [ ] **Step 5:** Write `docs/demo/phase-2.md`; update PROGRESS (session log; next action = Phase 3 plan, with Current Affairs still pending) and the roadmap row; commit `docs: Phase 2 notes and search runbook and status`.

---

## Open questions (suggested defaults — I will build the defaults unless you say otherwise)

| # | Question | Suggested default |
|---|---|---|
| Q1 | **Editor technology.** Custom block editor versus Tiptap (ProseMirror). | Tiptap; its JSON doc is the stored body (a validated subset). Saves weeks for a solo developer at the cost of one dependency, loaded on the note page only. |
| Q2 | **Which Notes features wait?** | Everything outside typed notes: saving passages from articles and lessons (needs Current Affairs / Learn), handwritten OCR, offline, annotations, version history, export, Ask AI on a note, add to revision. Confirm. |
| Q3 | **Free-tier caps (O1).** Any limit on the number of notes? | None; `notes.basic` is enabled and unlimited through the entitlement guard so a cap can be set later without code changes. |
| Q4 | **Trash purge without a job runner (D18).** | Lazy purge when the trash list loads plus a `notes:purge` command to run by hand; a scheduled job joins the pre-launch phase. |
| Q5 | **Notebooks.** | Six Prelims-subject notebooks + "Mains enrichment" + "Unfiled" are created lazily per user, plus user-defined ones; a note belongs to one notebook. Mains subjects get no notebooks (they overlap the Prelims ones, same reasoning as A6). |
| Q6 | **Search scope.** Spec 04 also lists news, forum, resources, mentors. | Notes, lessons, questions now; News tab and Forum tab shown disabled; no typo tolerance (`pg_trgm` later); the notifications bell stays a stub (Phase 7). |
| Q7 | **Lesson search while Learn is "last" (D16).** Lessons are seeded dummy data. | Search them anyway (they live in the real schema) and label seeded ones as they are labelled today; real content replaces them in Phase 8. |
| Q8 | **Seeded notes and re-seeding.** | Seed owns only the 6 sample notes and never overwrites a note the student edited (version > 1). |
| Q9 | **When Current Affairs is built later,** it adds `note_sources`, `source_excerpt` notes and the "Save passage" flow on top of this notes module with a new migration. | Yes; this plan leaves the `kind` column open for that. The full deferred plan is `2026-12-07-phase-2-current-affairs-and-notes.md` (its notes tasks are superseded by this plan; its remaining tasks still apply). |

## Self-review notes (author)
- **Spec coverage:** 13 FR-13-01/02/04 (Tasks 1, 2), FR-13-05 autosave + leave draft (Task 6), FR-13-20/21/22 list, filters, bulk, trash (Tasks 2, 5); 04 FR-04-20/21/24/25/27 (Tasks 3, 7). Deliberate cuts are in "Out of scope".
- **Type/name consistency:** `NoteDoc` (Task 1) is validated by `noteDocSchema` (Task 2) and produced by the Tiptap editor (Task 6); `version`/`version_conflict` (Task 2) is handled by `useNoteAutosave` (Task 6); `NoteCard.snippet` markers (Task 2) are consumed by `HighlightedSnippet` (Task 5) and `ResultRow` (Task 7); `SearchResult.href` (Task 3) is opened by the palette (Task 7); `recent_searches` (Task 1) is used by Task 3.
- **Size:** Tasks 2 and 6 are the largest (M/L, 2–3 days each); the rest are S/M. Total about 2 weeks for one developer, shorter than the original ~3 weeks because Current Affairs is out.
- **My calls here (owner may override):** Tiptap; lessons and questions in search; lazy notebooks and trash purge; `notes.basic` as the only new entitlement key; the Current Affairs plan is kept, not deleted.
