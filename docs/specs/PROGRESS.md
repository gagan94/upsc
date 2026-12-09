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
Owner decision (2026-12-09): **live verification is batched at the end.** Phase 2 Notes & Search is merged to `main` and deployed (smoke passed per the owner); the browser click-through (`scripts/e2e/phase2.mjs --only a,b`, twice) and a manual check are postponed until the remaining build phases are done, then run for all phases together.

Build order from here: (1) owner approves the Phase 3 (AI core) plan `docs/superpowers/plans/2026-12-09-phase-3-ai-core.md` and answers Q1–Q8; (2) Phases 4, 5, 7, 8 (see `99-roadmap.md`); (3) **Current Affairs** is built and tested on branch `claude/current-affairs` and waits for the owner to merge it (needs `INGEST_SECRET` and `INGEST_MARK_SAMPLE=true` on Render, migrations 0012–0013, then `phase2.mjs` scenarios c–e); (4) final pass: deploy, run every e2e script, visual check against Figma. Phases 0, 1 and 6 are live. Phase 9 stays deferred.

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
- 2026-12-09: Phase 2 **Current Affairs** built on the same branch: ingestion API (HMAC, idempotent), feed/state/digests/admin API, seed (21 sample articles, 2 digests), feed + filters + Preview, reader with save-passage and highlights, archive/digests, Home widget, planner article link, note Source panel, admin affairs screen, News search tab, mock producer + contract tests, e2e scenarios c–e. 501 API and 748 web tests pass. Live deploy and e2e run still need the owner (`docs/demo/phase-2.md`).
- 2026-12-09: Notes & Search merged to `main` (PR #9) and deployed; Current Affairs kept on `claude/current-affairs`. Owner chose to run all live testing at the end.
