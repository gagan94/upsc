# Phase 2 demo runbook: Notes & Search

> **STATUS: BUILT, NOT YET LIVE.** Code is on branch `claude/phase-2-implementation-plan-tislh3`. The migration, seed, deploy and live browser check below still need the owner's `.env` and accounts. Current Affairs is deferred (see `docs/superpowers/phase-2-followups.md`).

Stack setup is unchanged: see `docs/demo/phase-0.md`. Phase 2 adds one migration (`0011_light_doorman.sql`: the `notes` schema) and seeds six sample notes for the demo student. `./scripts/deploy.sh` runs **tests, migrate, seed, Render, Vercel, smoke** in order; smoke step 9 now also checks that `GET /api/v1/notes` without a token returns 401.

## 1. What is new
- **Notes** (`/notes`): notebooks (six Prelims subject notebooks, "Mains enrichment", "Unfiled", plus your own), filters by notebook / tag / text, sorting, bulk move / tag / delete, **Trash** (30 days, restore or delete forever).
- **Note editor** (`/notes/:id`): Tiptap rich text (headings, bold, italic, highlight, lists, quotes), title, tags, notebook and subject; **autosave** after 3 s with a status line; failed saves keep your text and a local draft; a **version-conflict banner** (keep your version as a copy, or load the latest) when the note changed in another tab.
- **Search** (`⌘K` / `Ctrl+K` or `/`): palette with recent searches; `/search` page with All / Lessons / Notes / Questions tabs and counts; match highlighting; questions show the stem only (no answers); empty state with suggestions, Browse syllabus and Ask AI.

## 2. Demo accounts
Every account uses `DEMO_PASSWORD` from the owner's `.env`.
| Account | Use it for |
|---|---|
| `student@example.com` | six sample notes, creating/editing/deleting notes, search |
| `student2@example.com` | proving notes are private (search returns no notes, a foreign note URL is a 404) |

## 3. Go-live steps (owner)
1. `pnpm --filter @upsc/api db:migrate` against the real database, then the seed (or just run `./scripts/deploy.sh`, which does both). It must end with `SMOKE OK`.
2. `DEMO_PASSWORD=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/phase2.mjs --base-url https://upsc-web-rho.vercel.app --out ./e2e-out` (see `scripts/e2e/README.md`). Run it twice; both runs should end `E2E OK`.
3. Click through by hand: create a note, type, wait for "Autosave on · Saved", reload; press `⌘K` and search "federalism"; search nonsense and use "Ask AI about …".

## 4. Verified so far (in the build environment, not live)
API tests (including PGlite e2e for notes and search) and web tests (696) pass; `tsc` is clean for both apps; `next lint` is clean. `phase2.mjs` passes `node --check` and `--dry-run` but has **not** been run against a browser yet.
