# Phase 6 demo runbook: Mentorship (free)

> **STATUS: IMPLEMENTED, NOT YET LIVE.** Built on branch `phase-6-mentorship`. Pending: apply the migration and seed to the real database, set `DEMO_MODE=true` on Render, run `./scripts/deploy.sh` (must end `SMOKE OK`), and run `scripts/e2e/phase6.mjs` against the live site. Nothing here has been verified live yet.

Stack setup (Supabase, Neon, Render, Vercel) is unchanged: see `docs/demo/phase-0.md`. Phase 6 adds one database migration (the `mentorship` schema) and seed data; `./scripts/deploy.sh` runs **tests, migrate, seed, Render, Vercel, smoke** in that order. Smoke now also checks that `GET /api/v1/mentors` without a token returns 401.

## 1. What is new

- **Find mentors** directory with search, expertise and language filters; mentor profile with bio, rating and public reviews.
- **Free booking** of an open slot with a session goal (12 h minimum notice, 30-day horizon, times shown in IST); My sessions and History.
- **Session room** that opens 10 minutes before the start: placeholder call area plus a "Join via meeting link" button; End session.
- **Private mentor feedback** (what went well, what to improve, next action, up to 8 suggested tasks) that the student can add to the planner one by one; student rating and public review.
- **Become a mentor**: application, admin approval at `/admin/mentors` (and removal of a review), then the **Mentor workspace** (upcoming sessions, session log with feedback, availability and profile).

## 2. Demo accounts

Passwords are never written here: every account uses `DEMO_PASSWORD` from the owner's `.env`.

| Account | Name | Use it for |
|---|---|---|
| `student@example.com` | Vinayaka | the student: booking, sessions, feedback, review (seeded history with all three mentors) |
| `student2@example.com` | Second Student | proving a booked slot disappears and feedback is private |
| `mentor1@example.com` | Ananya Sharma | mentor workspace, ending a session, writing feedback (has the "starting soon" session) |
| `mentor2@example.com`, `mentor3@example.com` | Rahul Menon, Meera Iyer | other directory entries (mentor3 has a completed session waiting for a review) |
| `applicant@example.com` | Applicant One | pending mentor application |
| `admin@example.com` | Admin | approving the application |

## 3. Before the demo (checklist)

- [ ] `DEMO_MODE=true` is set on the Render API service (and the service restarted). Without it the room only opens 10 minutes before the start and **End session fails with 409 `room_not_open`** for the "starting soon" booking. Turn it off again after the demo.
- [ ] The migration is applied and the seed has run (`./scripts/deploy.sh` does both; or `pnpm --filter @upsc/api db:migrate` then the seed CLI from the owner's `.env`, never with `NODE_ENV=production`).
- [ ] **The seed replays on every deploy.** A re-seed (a) moves the "starting soon" booking to `now + 5 minutes` and sets it back to confirmed, and (b) resets the demo's one-time data: the applicant goes back to a pending application with no mentor profile and the student role, and feedback, reviews and added feedback tasks on the seeded sessions are cleared. So: **re-seed right before the demo**, and **approve the applicant live during the demo, after the last deploy**. If you deploy after approving, the applicant is pending again.
- [ ] After a re-seed, the starting-soon session is only usable for about 15 minutes with DEMO_MODE off, and any time before it is completed with DEMO_MODE on. Do the room steps early.
- [ ] Open the site 2 minutes early to wake the free-tier API; Supabase project not paused.
- [ ] `scripts/smoke.sh "$WEB_URL"` prints `SMOKE OK`.
- [ ] Optional dress rehearsal: `PLAYWRIGHT_DIR=<dir> node scripts/e2e/phase6.mjs --base-url "$WEB_URL" --out ./e2e-out` (see `scripts/e2e/README.md`), **then re-seed again** so the demo data is fresh (the script books a slot, ends the starting-soon session and approves the applicant).

## 4. The demo script (about 10 minutes)

1. **Find a mentor (1 min).** Log in as `student@example.com`, open Mentorship, "Find mentors". Show the three cards with the "Sample profile" badge, filter by expertise or language, open Ananya Sharma: bio, rating, public reviews, no prices.
2. **Book a slot (2 min).** On her profile pick a date and the first open time (IST), write a goal (10+ characters), review the summary and "Confirm booking". You land on My sessions with a "Session booked!" banner and the new card. The booking also creates a "Mentor session with Ananya Sharma" task in the planner at that time.
3. **Second student cannot take it (1 min).** In a private window log in as `student2@example.com`, open the same profile and date: the slot you booked is no longer offered.
4. **Mentor side (3 min).** Log in as `mentor1@example.com`, Mentorship, "Mentor workspace": the booking is under Upcoming with the student's name and goal. Open the "Review my Polity answer-writing approach" session (the seeded starting-soon one), show the placeholder call area and "Join via meeting link", then "End session" and confirm ("End session now"). You land in the Session log: "Write feedback", fill the three sections, add two suggested tasks, "Publish feedback".
5. **Feedback to the student (2 min).** As `student@example.com`, History: open a session with feedback ("Federalism answer structure"), read it, "Add to planner" on one suggested task and show it in the planner Backlog. Open the Meera Iyer session ("Essay structure feedback"), rate it and "Submit review", then open Meera's profile: the review is public. Show that student2 opening the same feedback URL gets an error page.
6. **Become a mentor (2 min).** Log in as `applicant@example.com`: Mentorship, "Become a mentor" shows "Application received". Log in as `admin@example.com`, `/admin/mentors`, open Applicant One, "Approve". As the applicant again, a "Mentor workspace" link now appears; open it and show Availability, where the new mentor sets their weekly hours.

## 5. Known limits (say these before anyone asks)

- **Video is a placeholder.** "Live video is coming soon" plus the mentor's own meeting link (only some seeded mentors have one). Real in-platform video later replaces it through the video-provider interface.
- **Free sessions only:** no payments, prices, payouts or "verified" badges.
- **No cancel, reschedule or no-show handling** (D25): a booking goes confirmed, then completed, nothing else.
- **No pre-session preparation** (D26).
- **No notifications:** no email, in-app or calendar notices for bookings, feedback or approval.
- A booking adds a "Mentor session" task to the student's planner (seeded bookings do not have one); suggested tasks added from feedback reach it too.
- Minimum notice is 12 hours and the horizon 30 days, so the seed supplies a "starting soon" booking and completed sessions; the demo does not depend on waiting.
- Admin approval is a manual read of the application and credential links; nothing is verified automatically.
- Not checked by a human yet: visual match to Figma and the 390 px layout.

## 6. What is sample data

- The three mentors (Ananya Sharma, Rahul Menon, Meera Iyer) are seeded and flagged as sample: their profiles say "Sample profile" and carry the badge in the directory, profile and session cards.
- Three public reviews (5, 4, 5 stars) on those mentors are seeded and marked "Sample review".
- Four completed sessions and one starting-soon booking for `student@example.com`, and the published feedback on three of them, are seeded.
- The pending application of "Applicant One" is seeded sample text with an example.com credential link.
- Everything created during the demo (bookings, feedback, reviews, approvals) is real data in the database and stays until a re-seed overwrites the seeded rows.
