# Phase 1 end-to-end click-through

`phase1.mjs` drives a real browser (Playwright, Chromium) through the Phase 1 screens on a deployed site. It is run by hand; Playwright is deliberately **not** a repo dependency.

## One-time setup (any temp directory)

```sh
export PATH=$HOME/.local/node22/node_modules/node/bin:$HOME/.local/bin:$PATH
mkdir -p /tmp/pw && cd /tmp/pw && npm init -y >/dev/null && npm i playwright && npx playwright install chromium
```

## Run

The script finds Playwright through the `PLAYWRIGHT_DIR` environment variable (the directory that contains `node_modules/playwright`). Without it, plain `import` resolution is used (for example if you ran it from a directory that has Playwright installed).

```sh
cd <repo>
set -a; . ./.env; set +a          # provides DEMO_PASSWORD (never printed by the script)
PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/phase1.mjs --base-url https://<web-url> --out ./e2e-out
```

- `--dry-run` prints the planned scenarios and steps, needs no password, browser or network.
- `--only a,c` runs only some scenarios (a newstudent flow, b practice test, c student seeded data, d admin, e RBAC).
- `--headed` shows the browser; `--skip-warmup` skips the initial wait for `/api/v1/health` (Render free tier can take about a minute to wake).
- Exit code 0 = every step passed, 1 = at least one step failed, 2 = bad usage or Playwright missing.
- Output: progress on stderr; a JSON summary on stdout and in `<out>/summary.json`; one screenshot per step in `<out>` (`*-FAIL.png` for failures).

## What counts as a failure

Every step fails on any uncaught page error, any `console.error`, or any HTTP 4xx/5xx from the app's own origin, unless the step lists it in its `expect` array (none do today). A failing step does not stop the run: later steps and scenarios still execute (a failed log-in skips the rest of its scenario).

## Re-running

Titles and stems carry a timestamp. The script copes with `newstudent@example.com` having already finished onboarding (it skips the wizard and says so in the summary), with an old running or stale study session, and with a question that is already bookmarked. It does leave data behind: an extra completed task and one study session for `newstudent`, one practice set, a bookmark, two draft questions (`[E2E <stamp>] ...`) and one retired question. The seed itself is only needed once.

## Known differences from the plan text

- Password login lands on `/home`, not `/onboarding`; the script follows the "Finish personalising my workspace" banner.
- The builder offers 10/20/50 questions (not 5) and the shortest study session the dialog allows is 5 minutes; the script uses 10 questions and a 5-minute session that it ends after the first heartbeat (about 30 s).

# Phase 6 end-to-end click-through (Mentorship)

`phase6.mjs` uses the same setup, flags (`--base-url`, `--out`, `--dry-run`, `--only`, `--headed`, `--skip-warmup`), failure rule and exit codes as `phase1.mjs` (above). Run it by hand, never in CI:

```sh
cd <repo>
set -a; . ./.env; set +a          # provides DEMO_PASSWORD (never printed)
PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/phase6.mjs --base-url https://<web-url> --out ./e2e-out
```

Scenarios (`--only a,b,...`): **a** student books mentor1, opens the room, reads feedback, adds a suggested task, reviews the mentor3 session; **b** student2 no longer sees the booked slot and gets an error page on the first student's feedback URL; **c** mentor1 sees the booking, ends the starting-soon session, publishes feedback with two tasks; **d** applicant sees "Application received"; **e** admin approves at `/admin/mentors`; **f** applicant sees the Mentor workspace link.

Requirements and behaviour:

- Needs the Phase 6 seed (accounts `student`, `student2`, `mentor1`, `applicant`, `admin` @example.com, all with `DEMO_PASSWORD`) and **`DEMO_MODE=true` on the API**: without it, ending the starting-soon session fails with a message pointing at `DEMO_MODE`.
- The seeded "starting soon" booking is created at seed time + 5 minutes, so run the script soon after seeding. After that booking is completed, the script skips the steps that need it (and says so in `summary.json`) instead of failing; the same applies to the already-approved applicant and the already-reviewed mentor3 session.
- The first available slot is booked (no fixed time); the goal, review and feedback text carry a timestamp so re-runs do not collide. Each run leaves one extra booking for mentor1 (and its slot is taken until it is past), and re-seeding resets the applicant to a student with a pending application.
- 404 is expected (and checked) only for student2 opening the first student's feedback page.

# Phase 2 end-to-end click-through (Notes & Search)

`phase2.mjs` uses the same setup, flags (`--base-url`, `--out`, `--dry-run`, `--only`, `--headed`, `--skip-warmup`), failure rule and exit codes as `phase1.mjs`. Run it by hand, never in CI:

```
DEMO_PASSWORD=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/phase2.mjs --base-url https://<web-url> --out ./e2e-out
```

- Scenario `a` (student): sample notes visible, create + type + autosave, reload keeps the text, tags and notebook change, delete then restore from Trash, Ctrl+K search, search page tabs (no answers shown for questions), empty state with Ask AI, and a two-tab version conflict (the one expected 409).
- Scenario `b` (student2): sees none of the first student's notes in search and gets a not-found page for a foreign note id.
- Re-running leaves one extra `E2E note <stamp>` per run in the student's notes; delete it from Trash if you want a clean list.
- Not covered by the script: Undo after delete (the editor has none, see `docs/superpowers/phase-2-followups.md`).

# Notes v2 click-through (sections, saved lesson passages, word search)

`notes-v2.mjs` replaces `phase2.mjs` for the Notes pages (the editor and search UI changed). Same setup, flags and exit codes as `phase2.mjs`:

```
DEMO_PASSWORD=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/notes-v2.mjs --base-url https://<web-url> --out ./e2e-out
```

- Scenario `a` (student): notes home shows section and saved-passage counts and no type labels; the seeded Federalism note shows a saved passage with where it came from; create a note, add a second section, type in both, reload; single-word search shows subject › topic and note › section and the hit opens the right section; subject chips narrow results; the "saved passages" filter; a notebook page; delete then restore from Trash.
- Scenario `b` (student2): finds none of the first student's notes by that word and gets a not-found page for a foreign note id.
- Re-running leaves one extra `E2E sections <stamp>` note per run.
- Also: read a lesson at `/learn/lessons/:id`, tap Save beside a paragraph, save to a new note, open it and see the card with its source line. Re-running leaves an extra `E2E from lesson <stamp>` note.
