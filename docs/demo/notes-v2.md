# Notes v2 demo runbook: sections, saved lesson passages, word search

> **STATUS: BUILT, NOT YET LIVE.** Code is on branch `claude/wizardly-goldberg-2h9gim`. Migrations, seed, deploy and the live browser check need the owner's `.env` and accounts.

Stack setup is unchanged: see `docs/demo/phase-0.md`.

## 1. What is new
- **Sections.** Every note has sections (a new note starts with "Section 1", up to 50). Each section autosaves on its own and has its own version, so two tabs only clash on the same section. Add, rename, move, delete (with Undo). A section can have its own topic, else it uses the note's topic.
- **Saved lesson passages.** A passage saved from a lesson is a read-only card inside a section, with where it came from (subject › topic · lesson · lesson section). "Check source" tells you if the lesson text changed; you can update the copy, keep it, or remove it. No note types, no download or export.
- **Save to notes dialog** (`SaveToNotesDialog`): pick a note (recent, linked to this lesson, search, or new) and a section (suggested, existing, or new), add a comment and tags. Open it from the **simple lesson reader**: `/learn` → a subject → a lesson. Select text (or tap Save beside a paragraph) and a bar offers "Save to notes". Search results for lessons and the "Open in lesson" link on a saved passage open the reader at the right place. This reader is a basic one; Learn (a later phase) adds progress, quizzes and the rest.
- **Notes home:** all notes, each with its subject › topic, section count and saved-passage count; Filters (notebook, subject, tag, "has saved passages"); notebook pages at `/notes/notebooks/:id` (rename or delete your own notebooks).
- **Word search:** one word finds it anywhere (note titles, section titles, section text, saved passages, lesson text). Results are grouped by note or lesson (up to 3 matches each), each match says where it comes from, links to the exact section, and subject chips narrow the results.

## 2. Go-live steps (owner)
1. Migrations `0012`..`0015` and the seed: `./scripts/deploy.sh` runs tests, migrate, seed, Render, Vercel and smoke. It must end with `SMOKE OK`.
2. **Reindex once after deploy** (builds the search index for every existing note and lesson): `pnpm --filter @upsc/api notes:reindex`. Safe to repeat.
3. `DEMO_PASSWORD=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/notes-v2.mjs --base-url https://upsc-web-rho.vercel.app --out ./e2e-out`. Both scenarios should pass; run it twice.
4. By hand: read a lesson, select a sentence, save it into a section of an existing note, then open the note.
5. By hand: open "Federalism — my notes" (two sections, three saved passages); press `Ctrl+K`, search `ambedkar`, open the match; on `/search` click a subject chip.

## 3. Demo accounts
| Account | Use it for |
|---|---|
| `student@example.com` | the six sample notes (three now have a second section with saved passages) |
| `student2@example.com` | proving notes and saved passages are private |

## 4. Verified so far (build environment, not live)
API: 53 suites, 483 tests pass; `tsc` clean. Web: 101 files, 764 tests pass; `tsc` clean. `notes-v2.mjs` passes `node --check` and `--dry-run` but has **not** been run against a browser yet.
