# Spec writing progress (resume here)

**Last updated:** 2026-10-27 (all drafts complete)
**How to resume in a new session:** read `README.md` (this folder), then `DECISIONS.md`, then pick the first `[ ]` row below, open its Figma frames (see `figma/FRAME_INDEX.md`), copy `_template.md`, write the spec, tick the row, and update "Last updated". Specs are independent files, so any order works after 00/01.

Status key: `[ ]` not started, `[~]` in progress / partial, `[x]` done (first draft complete, not yet reviewed by owner).

| # | File | Scope | Status |
|---|------|-------|--------|
| 00 | `00-overview.md` | Vision, personas, goals/non-goals, module map, glossary, build order | [x] |
| 01 | `01-architecture.md` | Proposed stack, system design, AI layer, roles, NFRs, ingestion API for news service | [x] |
| 02 | `02-auth-onboarding-profile.md` | Public pages, guest preview, signup/login/Google, onboarding, profile & settings | [x] |
| 03 | `03-subscriptions-entitlements.md` | Plans, entitlements, quotas, billing, restricted accounts | [x] |
| 04 | `04-notifications-search.md` | Notification centre/preferences, global search | [x] |
| 05 | `05-learn-content.md` | Syllabus, subjects/modules/lessons, reader/video, lesson progress | [x] |
| 06 | `06-current-affairs.md` | Feed, filters, article reader, UPSC mapping, passages to notes, digests | [x] |
| 07 | `07-resources-acts-bills.md` | Magazines & Resources, Acts & Bills, source details | [x] |
| 08 | `08-prelims-practice.md` | MCQ practice, PYQs, mocks, All-India tests, analytics, AI MCQ generation | [x] |
| 09 | `09-mains-ai-evaluation.md` | Answer writing, upload handwritten, AI evaluation, rewrite loop, essay/ethics, papers | [x] |
| 10 | `10-planner-study-sessions.md` | Home, planner, tasks, focus timer, study sessions, AI weekly plan, calendar sync | [x] |
| 11 | `11-revision-flashcards.md` | Spaced repetition, flashcards, mistake notebook | [x] |
| 12 | `12-progress-gamification.md` | Progress tabs, analytics, streaks, XP, leaderboards, achievements | [x] |
| 13 | `13-notes.md` | Notebooks, editor, handwritten OCR, annotations, offline, trash | [x] |
| 14 | `14-ask-ai.md` | Panel and workspace, context, history, quotas, safety, tools | [x] |
| 15 | `15-forum-community.md` | Forum, communities, study circles, peer review, messaging, moderation | [x] |
| 16 | `16-mentorship.md` | Directory, booking, prep, live session, feedback, mentor workspace, application | [x] |
| 17 | `17-payments-payouts.md` | Mentor session payments, free sessions, platform fee, payouts, refunds | [x] |
| 18 | `18-admin-console.md` | Minimal admin: content, questions, users, plans, mentors, moderation, ingestion | [x] |
| 19 | `19-help-support.md` | Help centre, guides, support requests | [x] |
| 20 | `20-data-model.md` | Consolidated entity list and relationships across specs | [x] |
| 99 | `99-roadmap.md` | Build phases, task-breakdown guidance, open decisions register | [x] |

## Next action
Status 2027-01-02 (details: `99-roadmap.md` §2 "Current status").
- **Live:** Notes v2, lesson reader, Revision and the first Learn slice, deployed from `claude/wizardly-goldberg-2h9gim`. **Not merged to `main`** (owner decision 2027-01-02).
- **Deploying this branch:** Render builds `main` unless told otherwise. Append `&ref=<commit sha>` to `RENDER_DEPLOY_HOOK_URL` before running `./scripts/deploy.sh`. A plain hook call would put the old API back.
1. Try the live site by hand; run `scripts/e2e/notes-v2.mjs` and `revision.mjs`.
2. **Learn:** the rest of Phase 4 in `plans/2026-12-19-notes-revision-learn.md` (video, quizzes, locks, authoring, annotations).
3. **Current Affairs:** built on `claude/current-affairs`, waiting to be merged. Renumber its migrations (0012-0013 clash), set `INGEST_SECRET` and `INGEST_MARK_SAMPLE=true` on Render.
4. Phase 3 (AI core) plan awaits approval.

## Session log
- 2026-10-27: Brainstorm done (see `DECISIONS.md`). Figma file fully indexed (`figma/FRAME_INDEX.md`, 1,041 top-level frames). Tracking files created. Spec writing started.
- 2026-10-27: All 22 spec files drafted (00–20, 99). Figma review covered ~70 key screens; remaining state variants are indexed in `figma/FRAME_INDEX.md` and referenced by node id inside each spec. Next: owner review.
- 2026-10-27: Owner approved specs as fine and revised delivery plan (Learn last, solo dev, Neon/no Redis, no CI/CD, payments+video deferred). Updated `99-roadmap.md` §2, `DECISIONS.md` D15–D21, `01-architecture.md` §2a. Next: detailed Phase 0 plan (use superpowers:writing-plans).
- 2026-10-27: Phase 0 implementation plan saved (docs/superpowers/plans/2026-10-27-phase-0-demo-shell.md).
- 2026-10-27: D22 — auth via Supabase (Neon stays app DB). Phase 0 plan rewritten (14 tasks). Spec 02 and 01 annotated.
- 2026-10-28: Phase 0 code complete on branch `phase-0-demo-shell` (14 tasks + final-review fix wave, 28 commits). Live deployment pending owner accounts (Neon, Supabase, Render, Vercel) — see `docs/demo/phase-0.md`, `docs/superpowers/phase-0-followups.md`.
- 2026-10-30: **Phase 0 live and merged** (PR #1). Web https://upsc-web-rho.vercel.app, API https://upsc-api.onrender.com, Neon `upsc-demo` (Singapore, PG18), Supabase auth. Smoke OK; all 20 pages verified in a headless browser. Home screen is a simplified stand-in vs Figma (real home = Phase 1). Next: Phase 1 plan (Plan & practise).
- 2026-10-30: Phase 1 (Plan & practise) implemented on branch `phase-1-build` (API, web, seed, e2e script, runbook). Live migration, seed, deploy and e2e verification are pending — see `docs/demo/phase-1.md` and `docs/superpowers/phase-1-followups.md`.
- 2026-10-30: **Phase 1 live and merged** (PR #4 + boundary fix). Web https://upsc-web-rho.vercel.app, API https://upsc-api.onrender.com. Smoke 10/10, browser click-through 30/30. 20 feature tasks + final review fix wave + a production-only server/client boundary fix. Next: Phase 2 (Current affairs & Notes) — plan not yet written.
- 2026-11-29: Phase 6 (Mentorship, free) implemented on branch `phase-6-mentorship` (API, web, seed, e2e script, runbook). Live migration, seed, deploy and e2e verification are pending — see `docs/demo/phase-6.md` and `docs/superpowers/phase-6-followups.md`.
- 2026-12-07: Owner confirmed Phase 6 is verified and working live. Checked the same day: 381 API and 642 web tests pass, build succeeds.
- 2026-12-08: Phase 2 narrowed to **Notes & Search** (Current Affairs deferred). Built on branch `claude/phase-2-implementation-plan-tislh3`: notes/notebooks/trash/search API, seed notes, notes overview, Tiptap editor with autosave + conflict handling, search page and ⌘K palette, `scripts/e2e/phase2.mjs`. Live migration, deploy and e2e run are pending the owner — see `docs/demo/phase-2.md` and `docs/superpowers/phase-2-followups.md`.
- 2026-12-26: **Notes v2 built** on branch `claude/wizardly-goldberg-2h9gim` (sections, saved lesson passages with provenance, word-level search with where-from, notes home filters, notebook pages, Save-to-notes dialog). API 483 / web 764 tests pass. Live migrations 0012-0015, seed, `notes:reindex`, deploy and `scripts/e2e/notes-v2.mjs` run are pending the owner: see `docs/demo/notes-v2.md` and `docs/superpowers/notes-v2-followups.md`. **Next: Revision** (master plan `docs/superpowers/plans/2026-12-19-notes-revision-learn.md`), only after the owner confirms Notes live.
- 2026-12-27: **Revision v1 built** on branch `claude/wizardly-goldberg-2h9gim` (cards, scheduler v1, sessions with undo/pause/offline queue, suggestions from notes and lessons, automatic mistake cards, recap, trends, Home card, Settings limits, 30 sample cards). API 582 / web 819 tests pass. Live migration 0016, seed, deploy and `scripts/e2e/revision.mjs` run are pending the owner: see `docs/demo/revision.md` and `docs/superpowers/revision-followups.md`. **Next: Learn** (master plan), after the owner confirms Revision live.
- 2027-01-02: Status refreshed. Fixed lint errors that stopped the web production build and an editor test error that made `pnpm test` exit non-zero. Learn moved ahead of Phases 3-5 (owner request).
- 2027-01-02: Notes v2, Revision and Learn v1 deployed from `claude/wizardly-goldberg-2h9gim` (migrations 0012-0017, seed, reindex, smoke OK). 594 API and 844 web tests pass.
