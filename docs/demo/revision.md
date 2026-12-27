# Revision demo runbook: cards, daily sessions, mistakes, trends

> **STATUS: BUILT, NOT YET LIVE.** Code is on branch `claude/wizardly-goldberg-2h9gim`. Migration, seed, deploy and the live browser check need the owner's `.env` and accounts.

Stack setup is unchanged: see `docs/demo/phase-0.md`.

## 1. What is new
- **Cards.** A card has a question side and an answer side. Types: *Question and answer*, *Fill the blank* and *Mistake*. Make one by hand (Revision → New card) or from your notes and lessons. Edit, suspend, archive, delete (soft) and reschedule.
- **Add to revision is everywhere you study:** Notes (header button, *Save & add to revision*, each saved passage), lessons (each paragraph and the end-of-lesson panel), practice review (each question) and the mistake notebook.
- **Cards stay linked to their source.** Open a card: *Open source*; if the note or lesson text changed you can *Update card from source* or *Keep as is*; if it is gone the card keeps its last text.
- **Nothing is scheduled silently.** Cards from a source are *suggestions*: Notes editor → **Add to revision** (pick a section), or **Revise** beside a lesson paragraph. You tick the cards you want, may change the words, and press Save. New cards start tomorrow (or today if you tick it). The same passage never becomes two cards.
- **Mistake cards.** A wrong or guessed practice answer makes a mistake card automatically (due tomorrow, then 3 and 7 days). A new wrong answer sends it back to the start. "Add my mistakes" on Revision adds cards for older mistakes.
- **Daily session** (`/revision`): *Start revising* → what to revise (today's cards, my mistakes, one subject) and how many. One card at a time: *Show answer*, then rate **Forgot / Partly / Remembered / Easy** (keys `Space`, `1`-`4`). *Forgot* brings the card back later in the same session. Undo the last answer; Pause and Continue; a pause older than 24 hours ends.
- **Works with a bad connection.** Ratings are kept on the device and sent in order when the network is back. Repeating a send never double-counts.
- **Recap and trends.** Recap after each session (counts, time, next due, cards that were hard). `/revision/trends`: upcoming 14 days, and after 20 reviews: remembered %, streak, reviews per day, subjects forgotten most.
- **Limits.** 30 reviews and 10 new cards per day by default; change them in Settings → Revision. The reminder time is saved but no reminders are sent yet.
- **Home** has a Revision card with today's count and a link to continue.

## 2. Go-live steps (owner)
1. Migration `0016` and the seed: `./scripts/deploy.sh` runs tests, migrate, seed, Render, Vercel and smoke. It must end with `SMOKE OK`.
2. `DEMO_PASSWORD=... PLAYWRIGHT_DIR=/tmp/pw node scripts/e2e/revision.mjs --base-url https://upsc-web-rho.vercel.app --out ./e2e-out`. Both scenarios should pass.
3. By hand: answer a practice question wrong, then open Revision: the mistake card is there for tomorrow.
4. By hand: turn the network off in the browser while revising, rate two cards, turn it back on: both are sent, nothing is lost.

## 3. Demo accounts
| Account | Use it for |
|---|---|
| `student@example.com` | 30 sample cards (labelled *Sample*): some due today, some overdue, one in learning, new and upcoming ones, three mistake cards |
| `student2@example.com` | proving cards and sessions are private |

## 4. How the schedule works (plain words)
- A new card you remember comes back in 1 day (Easy: 4 days). *Forgot* brings it back in 10 minutes.
- A card you already know grows its gap: *Partly* a little, *Remembered* by its ease, *Easy* more. *Forgot* resets the gap to 1 day and makes the card a bit harder.
- Mistake cards follow 1 → 3 → 7 days first.
- Days change at midnight in your time zone (India by default). Whole days only; nothing is due "at 3:40 pm".

## 5. Verified so far (build environment, not live)
See the log line in `docs/specs/PROGRESS.md`. `scripts/e2e/revision.mjs` passes `node --check` and `--dry-run` but has **not** been run against a browser yet.
