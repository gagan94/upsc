# Phase 6 — Mentorship (free) design

**Date:** 2026-11-28 | **Owner decisions:** D20, D23, D24, D25, D26 in `docs/specs/DECISIONS.md` | **Parent spec:** `docs/specs/16-mentorship.md` | **Roadmap row:** `docs/specs/99-roadmap.md` §2, Phase 6

Items marked **(my call)** are choices the builder-side author made, not the owner. Everything else was stated by the owner.

## 1. Intent and why
Show a stakeholder the whole mentorship loop working: a student finds a mentor, books a free time slot, meets in a session room, and afterwards both sides leave feedback. Mentors get a small workspace to run this. The owner wants this built **end to end now**, with the one hard part, live video, replaced by a placeholder that can be swapped for real in-platform video (LiveKit, Phase 9) without rebuilding anything else.

## 2. Goals
1. A student can apply to become a mentor; an admin approves or rejects with a simple screen (D23).
2. Students browse a mentor directory and open a mentor profile showing rating, public reviews and next available time.
3. A mentor sets weekly availability; a student picks an open time from a Calendly-style picker and books it. Booking is free and instant. Times are shown in IST (D25 context).
4. At the scheduled time both parties open a **session room page** with a placeholder call area, behind a video-provider interface (D24).
5. After the session the student gives a rating and a **public** written review; the mentor writes **private** feedback to the student and may attach **suggested follow-up tasks**. The student decides which suggestions to add to their own planner (they are not added automatically).
6. A mentor workspace shows: availability setup, upcoming sessions, and a log of previous sessions.

## 3. Non-goals (deferred, already recorded)
- Payments, prices, payouts, refunds, coupons (Phase 9, O2).
- Cancellation, rescheduling, no-show handling and any related policy (D25).
- Pre-session preparation page, attachments, consent checkbox, AI prep brief (D26).
- Real video, chat, in-call notes, materials, screen share, device check, reconnect (Phase 9, D24).
- Annotated answers, recommended modules, "Save summary to Notes" (depend on Phases 2 and 4).
- Email, ICS invites and reminders (notification system is Phase 7).
- Mentor-side automated credentials verification (D23).

## 4. Anti-goals
- The placeholder room must not be a dead end that makes the demo look broken: it must clearly look like a session room and offer a working way to meet (the mentor's pasted meeting link).
- Mentor feedback to the student must never be visible to anyone except that student, that mentor and admins.
- Nothing in the planner may change without the student pressing add.

## 5. Constraints
- Build on the existing stack and conventions: NestJS modular monolith (`apps/api`), Next.js (`apps/web`), Neon Postgres with Drizzle, Supabase auth with roles kept in `identity.users` (D17, D18, D22). New backend code goes in a `mentorship` module as in spec 16 §6.
- Demo runs on seeded data in the real schema: seed several mentors (approved, with availability, a few completed sessions with public reviews) and one pending application (D4: honest labelling of seeded data, as in Phase 1 A9).
- Roles and entitlements: a user becomes a mentor by approval; gate booking with the existing entitlement library (`mentorship.book`) and mentor application with `mentor.apply` where the library already supports it.
- Follow the Figma frames listed in spec 16 §4 for the screens in scope (use `docs/specs/figma/FRAME_INDEX.md`). Prototype scaffolding buttons in Figma are ignored (roadmap §6.5).
- Per the project rule in `CLAUDE.md`, no product code until the plan exists (next step after this document is approved).

## 6. Decided behaviour

### 6.1 Mentor application and approval (D23)
Student account is the base; a mentor profile is an add-on. Application fields follow the 4-step Figma flow (profile, expertise, availability, review). Statuses used: `draft`, `submitted`, `approved`, `rejected`. Admin has one list of submitted applications and an approve / reject (with a reason) action. Credentials may be uploaded; the admin can view them; nothing is auto-verified and no "verified" badge is shown.

### 6.2 Availability and booking
- Mentor defines **weekly recurring windows** and can **block specific dates** (spec FR-16-11, FR-16-53). Session length is chosen by the mentor (one length per mentor, see 6.7).
- Student picks a date and time from open slots, adds a short **goal** (required by FR-16-12, kept as the only booking input since preparation is out), and confirms.
- Two students cannot take the same slot: enforce with a database uniqueness constraint inside a transaction; the loser sees "Slot just taken" with other open times.
- All times displayed in IST **(my call)**; times stored in UTC with a tz id so a timezone picker can be added later.
- Confirming a booking creates a fixed "Mentor session" task on the student's planner **(my call; keep if the Phase 1 planner supports a fixed task type cheaply, else drop)**.

### 6.3 Session room (D24)
- A page at a stable URL per booking, opening for both parties from 10 minutes before start (spec FR-16-30).
- It shows who is in the session, the start time, a timer and an **End session** button.
- The call area is rendered by a **video provider interface** (create room, issue join info for a user, describe how to render). The only implementation now is the placeholder: it shows a "video call coming soon" panel and a working **Join via meeting link** button using a link the mentor pastes on their profile **(my call: per-mentor link, not per-booking)**.
- Pressing End session by either side marks the booking `completed` **(my call)** and sends both to their feedback step. The booking lifecycle for this phase is `confirmed → completed` only (cancel states are deferred).

### 6.4 After the session
- **Student → mentor:** 1–5 stars and a written review, **public** on the mentor's profile. Allowed only for completed sessions, once per session. An admin can remove a review that breaks community rules **(my call; owner did not object when proposed)**.
- **Mentor → student:** written feedback with three fields (what went well, what to improve, next action) plus optional **suggested follow-up tasks** (title, optional due date). **Private** to student, mentor and admins.
- **Student:** reads the feedback and, per suggested task, presses **Add to planner**, which creates an ordinary Phase 1 task linked back to the session.
- Rating average shown on the profile; a mentor with no ratings shows "New mentor · No ratings yet". Average is shown from the first rating **(my call; spec proposes a minimum of 5, which would hide all data in a small seeded demo)**.

### 6.5 Mentor workspace
Three areas: set up availability (and meeting link, session length); **upcoming sessions** with a join button when the room opens; **previous session log** with the private feedback the mentor wrote and whether feedback is still pending. A read-only profile summary (average rating, public reviews) **(my call)**.

### 6.6 Student pages
Find Mentors (directory with search and a small set of filters: text, expertise, language **(my call: skip price, stage, rating-sort filters for now)**), mentor profile with booking, My Sessions (upcoming, history), feedback page.

### 6.7 Calls added after the builder check (all my call)
- **Session types:** dropped for Phase 6. Each mentor has one session length (and one meeting link). No type step in booking, no type filter. Spec 16's `session_types` table is deferred.
- **Demo timing:** the real room-open rule (10 minutes before start) stays, plus a **demo-mode switch** (env flag, off in production) that lets the room open at any time before the end. Booking keeps a minimum notice of 12 hours (spec FR-16-11), but the seed also creates one confirmed "starting soon" booking and several already-completed sessions with reviews, so the demo script does not depend on waiting. The demo script in section 8 uses those seeded bookings for steps 3 to 5; step 2 proves booking works on a future slot.
- **Completing sessions:** End session is blocked before the start time (except in demo mode). A confirmed booking whose end time plus 10 minutes has passed is treated as completed when read (computed on read, no scheduled job in this phase), so feedback and reviews unlock and lists do not fill with stale sessions.
- **Sign-in for seeded people:** follow the Phase 0/1 pattern (`docs/demo/phase-1.md` §2): seeded mentors, students and the applicant are real Supabase users created by the seed, all using `DEMO_PASSWORD` from the owner's `.env`, never written into the repo. Seeded content stays labelled as sample data (D4).

## 7. Left to the builder
Exact table/column design within spec 16 §6 (drop tables that serve only deferred features); API shapes; file storage for credential uploads (use whatever file handling already exists; if none exists, accept a link or filename for now); screen layout details from Figma; test strategy; how to seed the demo data; whether a minimal in-app "feedback available" indicator is needed without the notification system.

## 8. What "done" looks like (demo script)
1. Sign in as a student, open Find Mentors, filter, open a seeded mentor.
2. Book an open slot with a goal; see it in My Sessions and on the planner.
3. Sign in as that mentor; see the booking under upcoming sessions; open the session room, then End session.
4. As the mentor, write private feedback with two suggested tasks.
5. As the student, read the feedback, add one task to the planner, leave a rating and public review; see the review on the mentor profile.
6. Sign in as a new applicant, submit an application; as admin, approve it; the new mentor sets availability.
7. A second student cannot book the slot already taken in step 2.
