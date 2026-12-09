# Phase 2 demo runbook: Current Affairs, Notes & Search

> **STATUS: BUILT, NOT YET LIVE.** Code is on branch `claude/phase-2-implementation-plan-tislh3`. The migration, seed, deploy and live browser check below still need the owner's `.env` and accounts. Phase 2 now includes Current Affairs (ingestion API, feed, reader, save-passage-to-note, digests, admin review).

Stack setup is unchanged: see `docs/demo/phase-0.md`. Phase 2 adds three migrations (`0011` notes schema, `0012` affairs schema, `0013` article verification + note sources) and seeds sample notes, 21 original sample articles, two weekly digests and some reading state for the demo student. `./scripts/deploy.sh` runs **tests, migrate, seed, Render, Vercel, smoke** in order; smoke step 9 now also checks that `GET /api/v1/notes` without a token returns 401.

## 1. What is new
- **Notes** (`/notes`): notebooks (six Prelims subject notebooks, "Mains enrichment", "Unfiled", plus your own), filters by notebook / tag / text, sorting, bulk move / tag / delete, **Trash** (30 days, restore or delete forever).
- **Note editor** (`/notes/:id`): Tiptap rich text (headings, bold, italic, highlight, lists, quotes), title, tags, notebook and subject; **autosave** after 3 s with a status line; failed saves keep your text and a local draft; a **version-conflict banner** (keep your version as a copy, or load the latest) when the note changed in another tab.
- **Search** (`⌘K` / `Ctrl+K` or `/`): palette with recent searches; `/search` page with All / Lessons / Notes / Questions tabs and counts; match highlighting; questions show the stem only (no answers); empty state with suggestions, Browse syllabus and Ask AI.

- **Current Affairs** (`/current-affairs`): Today / Saved / Archive / Digests; filters in the URL (source, GS paper, Prelims/Mains, read state, sort, date, search); cards with Sample / Mapping pending badges, optimistic bookmark, **Preview** quick-overview panel. The **reader** (`/current-affairs/:id`) has the analysis, UPSC connection, exam relevance, related learning, a selection toolbar (**Save passage** → note with the exact quote, **Highlight**), read tracking, Add to planner, and report. Retracted articles show a banner (only in Saved). Notes saved from an article show a **Source panel** (ok / changed / unavailable).
- **Home** shows up to three of today's articles; planner tasks created from an article show an "Open article" link.
- **Admin** (`/admin/affairs`, admin and content editor): needs-review queue with mapping editor and retract, article reports, weekly digests (generate draft → publish), ingest log.
- **Ingestion API** (`/api/v1/ingest/v1/articles`): HMAC-signed (`X-Ingest-Timestamp`, `X-Ingest-Signature: sha256=…`), 300 s clock skew, idempotent on (source, sourceArticleId), returns 503 until `INGEST_SECRET` is set. `scripts/mock-news-producer.mjs` stands in for the real news service.

## 2. Demo accounts
Every account uses `DEMO_PASSWORD` from the owner's `.env`.
| Account | Use it for |
|---|---|
| `student@example.com` | six sample notes, creating/editing/deleting notes, search |
| `student2@example.com` | proving notes are private (search returns no notes, a foreign note URL is a 404) |
| `admin@example.com` | `/admin/affairs`: review queue, reports, digests, ingest log |

## 3. Go-live steps (owner)
0. On Render set `INGEST_SECRET` (a new random value; keep a copy only in your local `.env`) and `INGEST_MARK_SAMPLE=true`, then redeploy. Without the secret ingestion answers 503 (smoke step 10 accepts 401 or 503).
1. `pnpm --filter @upsc/api db:migrate` against the real database, then the seed (or just run `./scripts/deploy.sh`, which does both). It must end with `SMOKE OK`.
2. `DEMO_PASSWORD=... INGEST_SECRET=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/phase2.mjs --base-url https://upsc-web-rho.vercel.app --out ./e2e-out` (see `scripts/e2e/README.md`). Run it twice; both runs should end `E2E OK`.
3. Producer by hand: `INGEST_SECRET=... node scripts/mock-news-producer.mjs --api-url https://upsc-web-rho.vercel.app --count 3 --duplicate` prints `created id=…` ×3 and `duplicate id=…`; `--bad-signature` prints `rejected 401 …` and the call shows in the admin Ingest log; `--retract <id>` withdraws one (it disappears from Today and shows the banner in Saved).
4. Click through by hand: open Current Affairs, filter, Preview, read the Finance Commission article, select a paragraph and **Save passage**, follow Open to the note and its Source panel; then create a note, type, wait for "Autosave on · Saved", reload; press `⌘K` and search "federalism"; search nonsense and use "Ask AI about …".

## 4. Verified so far (in the build environment, not live)
API tests (501, including PGlite e2e for ingestion, feed, state, admin, digests, sources and search) and web tests (748) pass; `tsc` and `next lint` are clean; `node --test scripts/test/mock-news-producer.test.mjs` passes and an API test keeps the producer's payloads and signing in step with the contract. `phase2.mjs` passes `node --check` and `--dry-run` but has **not** been run against a browser yet.

## 5. Known limits
See `docs/superpowers/phase-2-followups.md` (sample text only, no real news service yet, Explain with AI disabled, reading does not auto-complete the planner task, Mains-only articles file into "Mains enrichment").
