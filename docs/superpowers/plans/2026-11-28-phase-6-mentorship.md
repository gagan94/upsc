# Phase 6 — Mentorship (free) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student finds a seeded mentor, books a free Calendly-style slot, opens a session room (placeholder call area), and afterwards leaves a public rating/review while the mentor writes private feedback with suggested follow-up tasks the student can add to their planner; a mentor workspace and a simple admin approval screen complete the loop — live on the existing demo stack with seeded sample data.

**Architecture:** Same modular monolith. New Postgres schema `mentorship` (FKs only to `identity.users`); new Nest module `mentorship` that imports `PlannerModule` to create a planner task on booking and when a student adds a suggested task. Live video sits behind a `VideoProvider` interface with one placeholder implementation (D24). Booking is free and instant; races are settled by a unique constraint; session completion is computed on read (no scheduled jobs). Web: Next.js App Router pages under `/mentorship` and `/admin/mentors`, calling the API through `serverApi` (server components) and `apiFetch` (client components).

**Tech Stack:** unchanged (Node 22, pnpm 9, NestJS 10, Drizzle + `drizzle-kit generate`, PGlite in tests, Jest + supertest, Next.js 15, Tailwind v4 tokens, Vitest + Testing Library, `zod`).

**Spec:** `docs/superpowers/specs/2026-11-28-phase-6-mentorship-design.md` (the approved design; read it first). Parent spec `docs/specs/16-mentorship.md` (§4 screens/Figma nodes, §5 requirements, §6 tables). Decisions D20, D23–D26 in `docs/specs/DECISIONS.md`. Reference code: `apps/api/src/{planner,admin,identity,billing,seed}`, `apps/web/src/{lib,components,app}`; Phase 1 plan `docs/superpowers/plans/2026-10-30-phase-1-plan-and-practise.md` for conventions.

## Global Constraints
- **Run every command with Node 22:** `export PATH=$HOME/.local/node22/node_modules/node/bin:$HOME/.local/bin:$PATH`. API tests `pnpm --filter @upsc/api test`; web tests `pnpm --filter @upsc/web test`; typecheck `pnpm --filter @upsc/api exec tsc --noEmit` and `pnpm --filter @upsc/web exec tsc --noEmit`.
- API prefix `/api/v1`; errors `{"error":{"code","message",...}}` via `AppError`; validation failures 400 `validation_failed` via `parse()` (`apps/api/src/common/validation.ts`); unknown or not-yours resource 404 `not_found`; wrong role 403 `forbidden`.
- Ids `newId()` (UUIDv7); timestamps `timestamptz` UTC; snake_case tables, camelCase Drizzle fields; migrations generated with `pnpm --filter @upsc/api db:generate`, never edited after applied; must apply on PGlite and Postgres 18. Add `mentorship` to `drizzle.config.ts` `schemaFilter` and to the drop list in `apps/api/test/db.ts`.
- **Roles come only from `identity.users.roles`.** Approval appends `'mentor'`. Mentor endpoints: `@UseGuards(AuthGuard, RolesGuard) @Roles('mentor')`; admin endpoints `@Roles('admin')`.
- **Times:** stored UTC; slot windows are defined in the mentor's `timezone` (default `Asia/Kolkata`); all student-facing times are shown in IST (design §6.2). Slot rules: grid starts at window start and steps by the mentor's `sessionMinutes`; minimum notice **12 h**, horizon **30 days** (constants `MIN_NOTICE_HOURS`, `HORIZON_DAYS` in `slots.ts`); no buffer between sessions (my call, design §6.7 era; YAGNI).
- **Booking lifecycle is only `confirmed → completed`** (D25 defers cancel/reschedule/no-show). Room opens `ROOM_OPENS_BEFORE_MIN = 10` before start; a confirmed booking whose `end + 10 min` has passed is settled to `completed` on read. `config.demoMode` (env `DEMO_MODE=true`, default false) lets the room open and End session work at any time.
- **Privacy:** mentor feedback is visible only to the booking's student, its mentor and admins. Student review text is public (profile) unless removed by an admin. A student's email and goal are never returned by public mentor endpoints.
- **Honesty:** every seeded mentor/review is flagged `is_sample` and the UI shows a "Sample profile" badge (D4); no payments, prices or "verified" badges appear anywhere (D23).
- **Entitlements:** add feature keys `mentorship.book` and `mentor.apply` (enabled, unlimited on the free plan); enforce with `@RequiresEntitlement` on `POST /bookings` and `POST /mentor/application/submit`.
- **Web:** reuse tokens/components (`AppShell`, `StubPage`, `ErrorPanel`, `components/ui/{Button,Field,Select,Chips,Tabs,Banner,Modal,Skeleton}`). **Server/client boundary:** constants and helpers used by server pages live in neutral modules (no `"use client"`), never exported from client components; `src/lib/server-client-boundary.test.ts` must stay green. Every page has loading-safe, empty and error states; controls are keyboard operable and labelled; responsive to 390 px.
- **Out of scope** (design §3): payments/prices, cancel/reschedule/no-show, preparation, real video/chat/notes/materials, annotated answers, notifications/email/ICS, automated credential verification, session types, price/stage/rating filters.

## Review Focus
1. **Double booking:** two simultaneous `POST /bookings` for the same slot → exactly one 201 and one 409 `slot_taken`; a slot overlapping an existing booking is never offered even after the mentor changes availability (Tasks 2, 6).
2. **Private feedback leakage:** another student, another mentor and an unauthenticated call all get 404/401 on feedback; no public mentor endpoint (directory, profile, reviews) ever contains feedback or a student's goal/email (Tasks 5, 8).
3. **Time edges:** a slot starting within 12 h or beyond 30 days is neither listed nor bookable; a blocked date removes its slots; a window ending at 24:00 IST yields a last slot ending exactly at midnight; `GET /mentors/:id/slots` for a mentor with no availability returns `[]`, not an error (Tasks 2, 5).
4. **Completion rules:** End session before start → 409 `room_not_open` (unless `demoMode`); an unended booking past `end + 10 min` reads as `completed` and unlocks feedback and review; reviewing twice → 409; reviewing someone else's booking → 404; reviewing before completion → 409 (Tasks 6, 7, 9).
5. **Roles:** approving an application grants `mentor` immediately (next request works) and approving twice is idempotent; a student calling `/mentor/*` gets 403; a mentor cannot book their own slot (400); a rejected applicant can re-apply (Tasks 3, 4, 6).

## File Structure
```
apps/api/
  drizzle/0010_*.sql                      # generated (Task 1)
  src/db/schema/mentorship.ts             # Task 1 (+ export in schema/index.ts)
  src/mentorship/{mentorship.module.ts, slots.ts, video-provider.ts,
    applications.service.ts, applications.controller.ts (student + admin),
    mentor-profile.service.ts, mentor-profile.controller.ts (/mentor/profile, /mentor/availability),
    mentors.service.ts, mentors.controller.ts (directory, profile, slots),
    bookings.service.ts, bookings.controller.ts (+ /mentor/bookings, room),
    feedback.service.ts, feedback.controller.ts, reviews.service.ts, reviews.controller.ts}  + *.spec.ts / *.e2e-spec.ts beside each
  src/seed/seed-mentorship.ts             # Task 10
apps/web/src/
  lib/{mentorship-tabs.ts, mentorship-format.ts, types.ts additions}
  components/mentorship/…                 # per task
  app/(app)/mentorship/{page.tsx (tabs: sessions | mentors | history | apply), mentors/[id]/page.tsx, sessions/[id]/page.tsx, room/[id]/page.tsx, workspace/page.tsx}
  app/admin/mentors/page.tsx  (+ AdminNav entry)
scripts/e2e/phase6.mjs ; docs/demo/phase-6.md
```

---

## PART A — API

### Task 1: Foundations (schema, config, feature keys)

**Files:**
- Create: `apps/api/src/db/schema/mentorship.ts`, generated migration `drizzle/0010_*.sql`, `apps/api/src/mentorship/mentorship.module.ts` (empty module for now, registered in `app.module.ts`), `apps/api/src/mentorship/schema.spec.ts`
- Modify: `schema/index.ts`, `drizzle.config.ts`, `test/db.ts`, `common/config.ts` (+ `config.spec.ts`), `billing/feature-keys.ts`, `seed/seed-billing.ts` (+ spec), `db/schema/planner.ts` (`TaskLink.type` adds `'mentor_session'`)

**Interfaces:**
- Produces schema `mentorship` with tables (all ids uuid pk unless noted):
  - `mentor_applications(id, user_id→identity.users, payload jsonb $type<ApplicationPayload>, status text ['draft','submitted','approved','rejected'], review_notes text null, submitted_at null, reviewed_by uuid null→users, reviewed_at null, created_at, updated_at)`; `ApplicationPayload = { fullName: string; headline: string; background: string; expertiseTags: string[]; languages: string[]; bio: string; credentials: { label: string; link: string }[] }`; partial unique index `(user_id) where status in ('draft','submitted')`.
  - `mentor_profiles(user_id pk→users, headline, bio, expertise_tags text[], languages text[], session_minutes int default 30, meeting_link text null, timezone text default 'Asia/Kolkata', accepts_new bool default true, is_sample bool default false, approved_at, created_at, updated_at)`.
  - `availability_rules(id, mentor_id→mentor_profiles.user_id, weekday int 0–6 (0 = Monday), start_minute int, end_minute int)` with a check `0 ≤ start < end ≤ 1440`; `availability_blocks(id, mentor_id, block_date date)` unique `(mentor_id, block_date)`.
  - `bookings(id, student_id→users, mentor_id→mentor_profiles.user_id, start_at timestamptz, end_at timestamptz, goal text, status text ['confirmed','completed'] default 'confirmed', completed_at null, created_at)` with **unique `(mentor_id, start_at)`** and index `(student_id, start_at)`.
  - `mentor_feedback(booking_id pk→bookings, went_well text, improve text, next_action text, tasks jsonb $type<SuggestedTask[]> default '[]', published_at)`; `SuggestedTask = { id: string; title: string; dueDate: string | null }` (`dueDate` = `YYYY-MM-DD`).
  - `feedback_task_adds(booking_id→bookings, suggestion_id text, task_id uuid→planner.tasks)` pk `(booking_id, suggestion_id)`.
  - `mentor_reviews(booking_id pk→bookings, student_id, mentor_id, stars int 1–5, body text, status text ['visible','removed'] default 'visible', removed_by null, removed_at null, created_at)`.
- Produces: `AppConfig.demoMode: boolean` (`env.DEMO_MODE === 'true'`); feature keys `mentorship.book`, `mentor.apply` enabled/unlimited on the free plan.
- Exports `ApplicationPayload`, `SuggestedTask` types from the schema file.

- [ ] **Step 1: Write failing tests.** `schema.spec.ts` (uses `createTestDb`): inserting two bookings with the same `(mentor_id, start_at)` throws a unique violation; two `draft`/`submitted` applications for one user throw but an `approved` + new `draft` is allowed; an availability rule with `start_minute = end_minute` is rejected. `config.spec.ts`: `demoMode` false by default, true only for the exact string `'true'`. seed-billing spec: free plan has both new keys.
- [ ] **Step 2: Run** `pnpm --filter @upsc/api test -- schema config seed-billing` → FAIL.
- [ ] **Step 3: Implement** the schema file, exports, `drizzle.config` + `test/db.ts` lists, config field, feature keys, `TaskLink` type; run `pnpm --filter @upsc/api db:generate` and commit the SQL.
- [ ] **Step 4: Run** the full API suite and `tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(api): mentorship schema, demo-mode flag and feature keys`.

### Task 2: Slot engine (pure)

**Files:** Create `apps/api/src/mentorship/slots.ts`, `slots.spec.ts`

**Interfaces:**
- Produces `MIN_NOTICE_HOURS = 12`, `HORIZON_DAYS = 30`, and
  `generateSlots(input: { rules: {weekday:number;startMinute:number;endMinute:number}[]; blockedDates: string[]; booked: {start:Date;end:Date}[]; sessionMinutes: number; tz: string; from: Date; to: Date; now: Date }): { start: Date; end: Date }[]` — sorted ascending, clipped to `[max(from, now+12h), min(to, now+30d)]`, excluding slots that overlap any `booked` range or fall on a blocked local date. Uses `dayRange`/`localDateOf`/`addDaysISO` from `common/dates.ts`; weekday 0 = Monday.
- Consumed by Tasks 5 and 6.

- [ ] **Step 1: Write failing tests** (IST, fixed `now = 2026-12-01T00:00:00Z`): Monday 18:30–20:00 window with `sessionMinutes: 30` → three slots `13:00Z, 13:30Z, 14:00Z` that Monday (18:30 IST = 13:00Z); a window 23:00–24:00 gives a last slot ending `2026-…T18:30:00Z` (midnight IST); a blocked date removes that day's slots; a booked range overlapping the middle slot removes only it (and a booking offset by 15 min removes the two slots it touches); slots inside `now+12h` and past `now+30d` are dropped; `from > to` and empty rules return `[]`; window length not a multiple of the session length drops the partial slot.
- [ ] **Step 2: Run** `pnpm --filter @upsc/api test -- slots` → FAIL. **Step 3: Implement** `generateSlots`. **Step 4: Run** → PASS. **Step 5: Commit** `feat(api): mentor slot engine`.

### Task 3: Mentor application and admin approval

**Files:** Create `apps/api/src/mentorship/{applications.service.ts,applications.controller.ts,applications.e2e-spec.ts}`; modify `mentorship.module.ts`.

**Interfaces:**
- `ApplicationsService`: `getMine(userId): ApplicationView | null` (latest), `saveDraft(userId, payload: Partial<ApplicationPayload>): ApplicationView`, `submit(userId): ApplicationView` (requires complete payload: fullName, headline 5–120, background ≥ 20, ≥ 1 expertise tag, ≥ 1 language, bio 20–1000; credentials optional ≤ 5), `listForAdmin(status?): AdminApplicationView[]` (includes applicant name/email, payload, status, submittedAt), `approve(adminId, applicationId): void`, `reject(adminId, applicationId, reason: string): void`. `ApplicationView = { id, status, payload, reviewNotes: string | null, submittedAt: string | null }`.
- Approve: in one transaction set status `approved`, append `'mentor'` to `users.roles` (idempotent, no duplicates), upsert `mentor_profiles` from the payload (`headline`, `bio`, `expertise_tags`, `languages`, defaults for the rest, `approved_at = now`). Approving an already-approved application is a no-op 200. Reject requires a reason (1–500 chars); only `submitted` applications can be approved/rejected, else 409 `invalid_state`. A user with status `rejected` may start a new draft; a user who is already a mentor cannot (409).
- Endpoints: `GET /mentor/application`; `PUT /mentor/application` (draft save); `POST /mentor/application/submit` (`@RequiresEntitlement('mentor.apply')`) — all `AuthGuard`, no mentor role needed. Admin (`@Roles('admin')`): `GET /admin/mentors/applications?status=`, `POST /admin/mentors/applications/:id/approve`, `POST /admin/mentors/applications/:id/reject` body `{ reason }`.

- [ ] **Step 1: Write failing e2e tests:** save draft then submit with missing bio → 400; submit complete → status `submitted`; second submit while submitted → 409; admin list shows it, student gets 403 on admin routes; approve → application `approved`, `GET /me` roles include `mentor`, a profile row exists, and the user can immediately call a `@Roles('mentor')` endpoint (use `GET /mentor/profile` once Task 4 exists, otherwise assert via `GET /me`); approving twice leaves exactly one `mentor` in roles; reject without reason → 400; reject then re-apply works; user B cannot read user A's application.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** service/controller with `parse()` schemas beside the controller. **Step 4: Run** full suite + tsc → PASS. **Step 5: Commit** `feat(api): mentor application and admin approval`.

### Task 4: Mentor profile and availability endpoints

**Files:** Create `apps/api/src/mentorship/{mentor-profile.service.ts,mentor-profile.controller.ts,mentor-profile.e2e-spec.ts}`.

**Interfaces:**
- `GET /mentor/profile` → `{ profile: { headline, bio, expertiseTags, languages, sessionMinutes, meetingLink, timezone, acceptsNew } }`; `PUT /mentor/profile` body same fields (headline 5–120, bio 20–1000, sessionMinutes one of 30/45/60, `meetingLink` null or an `https://` URL ≤ 300 chars).
- `GET /mentor/availability` → `{ rules: {id,weekday,startMinute,endMinute}[], blocks: {id,date}[] }`; `PUT /mentor/availability` body `{ rules: {weekday,startMinute,endMinute}[], blocks: string[] }` replaces both sets atomically; rules must not overlap within a weekday and must satisfy `0 ≤ start < end ≤ 1440`, minutes multiples of 15; ≤ 20 rules; blocks are future-or-today dates, ≤ 60. Existing bookings are never touched.
- All under `@Roles('mentor')`.

- [ ] **Step 1: Write failing e2e tests:** student → 403, anonymous → 401; profile round-trip; non-https meeting link → 400; overlapping rules on one weekday → 400; `end_minute` 1500 → 400; PUT availability then GET returns the same; replacing availability keeps existing bookings (insert one via db first); mentor A's PUT does not change mentor B's rules.
- [ ] **Step 2–4:** FAIL → implement → full suite + tsc PASS. **Step 5: Commit** `feat(api): mentor profile and availability`.

### Task 5: Directory, public profile and slots

**Files:** Create `apps/api/src/mentorship/{mentors.service.ts,mentors.controller.ts,mentors.e2e-spec.ts}`.

**Interfaces:**
- `GET /mentors?q=&expertise=&language=&cursor=` (any authed user; `AuthGuard`) → `{ mentors: MentorCard[], nextCursor }` with `MentorCard = { id, name, headline, expertiseTags, languages, sessionMinutes, ratingAvg: number | null, ratingCount: number, nextSlot: string | null, isSample: boolean }`. Only mentors whose user has role `mentor` and `accepts_new` appear. `q` matches name/headline (case-insensitive substring); `expertise`/`language` match array membership. Rating aggregates only `visible` reviews; average rounded to 1 decimal, `null` when count is 0. Keyset pagination with `common/cursor.ts` (limit default 20).
- `GET /mentors/:id` → `{ mentor: MentorCard & { bio, reviews: { stars, body, createdAt, studentFirstName }[] (visible only, newest first, ≤ 20) } }`; never returns meeting link, email or any booking/feedback data. Unknown or non-mentor id → 404.
- `GET /mentors/:id/slots?from=YYYY-MM-DD&to=YYYY-MM-DD` (range ≤ 14 days, else 400) → `{ slots: { start: string; end: string }[], timezone: 'Asia/Kolkata' }` from `generateSlots` using the mentor's rules/blocks and all confirmed/completed bookings.
- Produces `MentorsService.nextSlot(mentorId, now): Promise<Date | null>` and `MentorsService.slotsFor(mentorId, from: Date, to: Date, now: Date)` for reuse by Task 6.

- [ ] **Step 1: Write failing e2e tests** (insert mentors/rules/bookings via db helpers): non-mentors absent from the list; `q`, `expertise`, `language` filters; a mentor with no ratings has `ratingAvg: null`; a removed review is excluded from the average and from `reviews`; profile response has no `meetingLink`/`email`/`goal`/`feedback` keys (assert on the serialized JSON string); slots exclude booked times; range of 15 days → 400; mentor with no rules → `[]`; unauthenticated → 401.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(api): mentor directory, profile and slots`.

### Task 6: Bookings (create, list, settle-on-read, planner task)

**Files:** Create `apps/api/src/mentorship/{bookings.service.ts,bookings.controller.ts,bookings.e2e-spec.ts}`; modify `mentorship.module.ts` (imports `PlannerModule`).

**Interfaces:**
- `BookingsService`: `create(studentId, input: { mentorId: string; start: Date; goal: string }): BookingView`; `listForStudent(userId, status: 'upcoming' | 'history')`, `listForMentor(mentorId, status)`, `get(userId, bookingId): BookingView` (student or mentor of that booking, else 404); `settleDue(userId, now = new Date()): Promise<void>` — `UPDATE … SET status='completed', completed_at=end_at + 10 min WHERE status='confirmed' AND end_at + interval '10 minutes' <= now AND (student_id = $1 OR mentor_id = $1)`, called at the start of every list/get/room/feedback/review call.
- `BookingView = { id, status, startAt, endAt, goal, mentor: { id, name, headline, isSample }, student: { id, name }, feedbackPublished: boolean, reviewed: boolean, roomOpensAt: string }` (`roomOpensAt = startAt − 10 min`).
- `create` rules: start must be one of the mentor's current slots from `slotsFor` (else 409 `slot_unavailable`); unique-violation on `(mentor_id,start_at)` or an overlapping booking → 409 `slot_taken`; student ≠ mentor (400 `validation_failed`); goal 10–300 chars; mentor must be an approved mentor with `accepts_new` (404 otherwise). On success also create a planner task via `TasksService.create(studentId, { title: 'Mentor session with <name>', activityType: 'mentor_session', durationMin: sessionMinutes, scheduledStart: start, linked: { type: 'mentor_session', id: bookingId, href: '/mentorship/sessions/<id>' } })` in the same request; if task creation throws, the booking still stands (log, do not fail).
- Endpoints: `POST /bookings` (`@RequiresEntitlement('mentorship.book')`) body `{ mentorId, start (ISO), goal }` → 201 `{ booking }`; `GET /bookings?status=upcoming|history` (student) → `{ bookings }` (upcoming: `confirmed` ordered by start asc; history: `completed` desc); `GET /bookings/:id`; mentor: `GET /mentor/bookings?status=` (`@Roles('mentor')`, returns the same view; mentors see the student's name and goal).

- [ ] **Step 1: Write failing e2e tests:** booking a listed slot → 201, appears in student's upcoming and the mentor's upcoming, and a planner task exists for the student (`GET /planner/range`); booking the same slot with **two concurrent requests** (`Promise.all`) → one 201 and one 409 `slot_taken`; a time not on the grid, inside 12 h, or beyond 30 days → 409 `slot_unavailable`; own-mentor booking → 400; goal of 5 chars → 400; a booking whose `end + 10 min` is in the past (insert directly) reads as `completed` in `history` and is gone from `upcoming`; after a mentor replaces availability the existing booking remains and its time is no longer offered by `/mentors/:id/slots`; student B gets 404 on student A's booking; the booking list never includes other students' bookings.
- [ ] **Step 2–4:** FAIL → implement (`create` in a transaction that re-reads the slot and relies on the unique index; map the unique-violation error to `slot_taken`) → PASS. **Step 5: Commit** `feat(api): free mentor bookings with planner task`.

### Task 7: Video provider and session room

**Files:** Create `apps/api/src/mentorship/{video-provider.ts,video-provider.spec.ts,room.e2e-spec.ts}`; modify `bookings.controller.ts`, `bookings.service.ts`, `mentorship.module.ts`.

**Interfaces:**
- `video-provider.ts`: `export const VIDEO_PROVIDER = Symbol('VIDEO_PROVIDER')`; `interface VideoProvider { describe(booking: { id: string; mentorMeetingLink: string | null }, user: { id: string; role: 'student' | 'mentor' }): VideoJoin }`; `type VideoJoin = { kind: 'placeholder'; meetingLink: string | null; message: string }` (a union that real providers extend with e.g. `{ kind: 'livekit'; url: string; token: string }` in Phase 9). Class `PlaceholderVideoProvider` returns `{ kind: 'placeholder', meetingLink, message: 'Live video is coming soon. Join using the mentor's meeting link.' }`; bound in the module via `{ provide: VIDEO_PROVIDER, useClass: PlaceholderVideoProvider }`.
- `GET /bookings/:id/room` (student or mentor of that booking; mentors reach the same path) → `{ booking: BookingView, video: VideoJoin, canEnd: boolean, now: string }`; 409 `room_not_open` with `{ opensAt }` before `start − 10 min` unless `config.demoMode`; after `end + 10 min` the booking is settled and the response still works (read-only, `canEnd: false`). `POST /bookings/:id/end` → `{ booking }` with status `completed` (`completed_at = now`); 409 `room_not_open` before the start unless `demoMode`; ending an already completed booking is idempotent 200.

- [ ] **Step 1: Write failing tests:** `video-provider.spec.ts`: placeholder returns the mentor's link and `kind: 'placeholder'`, and `null` link when unset. `room.e2e-spec.ts`: room before the 10-minute window → 409 with `opensAt`; inside the window → 200 for student and mentor, 404 for a third user; `End session` before start → 409; after start → `completed`; ending twice → 200 both times; with `demoMode: true` config the room opens and ends for a booking next week; unauthenticated → 401.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(api): session room behind a video-provider interface`.

### Task 8: Mentor feedback and suggested tasks

**Files:** Create `apps/api/src/mentorship/{feedback.service.ts,feedback.controller.ts,feedback.e2e-spec.ts}`.

**Interfaces:**
- `POST /mentor/bookings/:id/feedback` (`@Roles('mentor')`) body `{ wentWell (1–2000), improve (1–2000), nextAction (1–1000), tasks?: { title (1–200), dueDate?: 'YYYY-MM-DD' | null }[] (≤ 8) }` → 201 `{ feedback }`; booking must belong to this mentor and be `completed` (else 409 `not_completed`; not theirs → 404); one feedback per booking (second → 409 `already_published`). The service assigns each suggestion an `id` (`newId()`).
- `GET /bookings/:id/feedback` (student of that booking, the booking's mentor, or admin) → `{ feedback: { wentWell, improve, nextAction, tasks: (SuggestedTask & { added: boolean })[], publishedAt } | null }` (`null` when not yet published; anyone else → 404).
- `POST /bookings/:id/feedback/tasks/:suggestionId/add` (student only) → 200 `{ task: TaskView }`: creates a planner task via `TasksService.create` (`title`, `activityType: 'other'`, `scheduledStart` = `dueDate` at 09:00 IST or null, `linked: { type: 'mentor_session', id: bookingId, href: '/mentorship/sessions/<id>' }`, `source: 'system'`) and records `feedback_task_adds`; calling it again returns the same task (idempotent, no duplicate planner rows); unknown suggestion id → 404.
- Admin read access uses `user.roles.includes('admin')`.

- [ ] **Step 1: Write failing e2e tests:** mentor publishes for a completed booking → 201 and student reads it with `added: false`; before completion → 409; second publish → 409; **student B, mentor B and an unauthenticated call cannot read it (404/401)**; admin can; adding a suggestion creates exactly one planner task even when called twice and flips `added` to true; the planner task carries the link; mentor cannot call the add endpoint (403 or 404); the mentor's own booking list for another mentor's booking → 404 on publish.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(api): private mentor feedback with suggested planner tasks`.

### Task 9: Student reviews and admin removal

**Files:** Create `apps/api/src/mentorship/{reviews.service.ts,reviews.controller.ts,reviews.e2e-spec.ts}`; modify `applications.controller.ts` or add `admin-mentors.controller.ts` for the admin route.

**Interfaces:**
- `POST /bookings/:id/review` (student of the booking) body `{ stars: 1–5 int, body: string 1–1000 }` → 201 `{ review }`; booking must be `completed` (else 409 `not_completed`), one review per booking (409 `already_reviewed`), not the student's booking → 404. Review appears in `GET /mentors/:id` and the rating aggregate.
- `GET /bookings/:id` view already exposes `reviewed` (Task 6) — wire it to this table.
- `DELETE /admin/mentors/reviews/:bookingId` (`@Roles('admin')`) → sets `status='removed'`, `removed_by`, `removed_at`; 204; idempotent; the aggregate and public list drop it immediately.

- [ ] **Step 1: Write failing e2e tests:** review before completion → 409; valid review → 201 and `ratingAvg`/`ratingCount` on the mentor card update (two reviews of 5 and 4 → 4.5, count 2); second review → 409; stars 0 or 6 → 400; student B's review attempt → 404; the public profile review has `studentFirstName` and no email/goal; admin removal drops it from list and average, student gets 403 on the admin route.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(api): public mentor reviews with admin removal`.

### Task 10: Seed data

**Files:** Create `apps/api/src/seed/seed-mentorship.ts`, `seed-mentorship.spec.ts`; modify `seed/seed-identity.ts` (`DEMO_USERS`), `seed/run-seed.ts` (`SEEDERS`, `SeedReport` counts), `seed/run-seed.spec.ts`.

**Interfaces / content:**
- Add demo users (all `DEMO_PASSWORD`): `mentor1@example.com` "Ananya Sharma" (Polity), `mentor2@example.com` "Rahul Menon" (Economy), `mentor3@example.com` "Meera Iyer" (Essay & ethics) with role `['student','mentor']`; `student2@example.com` "Second Student"; `applicant@example.com` "Applicant One" (student).
- `seedMentorship(db, ctx)`: for each mentor a `mentor_profiles` row (`is_sample: true`, bios that say "Sample profile", one with a `meetingLink` of `https://meet.example.com/sample-room`), weekly availability (e.g. Mon–Sat evenings 18:00–21:00 IST, one mentor also Sunday morning), one blocked date; bookings for `student@example.com`: **one confirmed "starting soon" booking** (start = `now + 5 min`, using `ctx.now`) with mentor1, several `completed` bookings in the past (two with mentor1, one each with mentor2/3) with published feedback (two suggested tasks each) and visible reviews (stars 5, 4, 5, …) so ratings are non-empty; mentor3 has one completed booking without a review to demo reviewing; a `submitted` application for `applicant@example.com`. All ids deterministic via `seedId(...)`; reruns are idempotent (use `onConflictDoUpdate`/`DoNothing`). Never create bookings for the starting-soon slot twice.
- `SeedReport` gains `mentors`, `bookings`, `reviews` counts computed from deterministic ids, like Phase 1.

- [ ] **Step 1: Write failing tests:** after `runSeed` twice with a pinned `now`, counts are `mentors: 3`, `reviews` ≥ 4 and unchanged on the second run; the starting-soon booking's `start_at` is `now + 5 min`; every mentor profile has `is_sample = true`; the pending application is `submitted`; mentor ratings via the `/mentors` endpoint are non-null for mentors 1 and 2.
- [ ] **Step 2–4:** FAIL → implement → full API suite + tsc PASS. **Step 5: Commit** `feat(api): seed demo mentors, bookings, reviews and a pending application`.

---

## PART B — Web

All web tasks: add types to `apps/web/src/lib/types.ts` matching the API views above (`MentorCard`, `MentorProfileView`, `SlotView`, `BookingView`, `RoomView`, `FeedbackView`, `ApplicationView`, `AvailabilityView`); tests are Vitest + Testing Library next to the component (mock `apiFetch`/`serverApi` like the planner tests); each task ends with the web suite + `tsc` green and the boundary test still passing.

### Task 11: Mentorship hub shell, My Sessions and history

**Files:** Create `lib/mentorship-tabs.ts` (neutral: `MENTORSHIP_TABS = ['sessions','mentors','history','apply'] as const`, `isMentorshipTab`), `lib/mentorship-format.ts` (neutral: `formatSessionTime(iso): string` in IST, e.g. "Tue 8 Dec, 6:30 pm IST"; `starsLabel(avg, count)`), `components/mentorship/{MentorshipTabs.tsx,SessionCard.tsx,SessionsList.tsx}`, `app/(app)/mentorship/page.tsx` (replaces the stub; server page reading `?tab=`), tests. Mentors (role `mentor`) additionally see a "Mentor workspace" link (Task 14) — read `user.roles` from `/me`.

**Behaviour:** `sessions` tab = upcoming bookings (`GET /bookings?status=upcoming`) as cards: mentor name, time in IST, goal, a **Join session** link to `/mentorship/room/:id` (always shown; room page explains if early) and "View details"; empty state "No sessions yet — Find a mentor" linking to the `mentors` tab. `history` tab = completed bookings with "Feedback available" / "Awaiting feedback" and "Rate this session" badges linking to `/mentorship/sessions/:id`. `mentors` and `apply` tabs render content from Tasks 12 and 14. Error state via `ErrorPanel`.

- [ ] **Step 1: Write failing tests:** tab ids round-trip through `isMentorshipTab`; `formatSessionTime('2026-12-08T13:00:00Z')` → contains "6:30 pm" and "IST"; `SessionsList` shows empty state, a card per booking and the Join link href; history shows the three badges correctly; the server page passes the boundary test.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): mentorship hub, my sessions and history`.

### Task 12: Find Mentors, mentor profile and booking

**Files:** Create `components/mentorship/{MentorCard.tsx,MentorFilters.tsx,SlotPicker.tsx,BookingForm.tsx,ReviewList.tsx}`, `app/(app)/mentorship/mentors/[id]/page.tsx`; the directory itself renders inside the `mentors` tab of `app/(app)/mentorship/page.tsx` (Task 11), tests.

**Behaviour:** directory with search box, expertise and language selects (build the option lists from the returned cards), cards per Figma `108:3825` ("★ 4.5 · 12 ratings" or "New mentor · No ratings yet", "Next available <time>", "Sample profile" badge, "View profile"), "Load more" via cursor. Profile (`108:4355`): about, expertise, languages, session length, public reviews; **SlotPicker**: a 14-day date strip (week arrows) + the day's slots as buttons from `GET /mentors/:id/slots`, all in IST; selecting a slot opens the **BookingForm** (goal 10–300 chars with counter, a "Review and confirm" summary of mentor/time/goal, "Confirm booking"). On 409 `slot_taken`/`slot_unavailable` show "Slot just taken" and reload the slots; on success go to `/mentorship?tab=sessions` with a success banner. No price anywhere.

- [ ] **Step 1: Write failing tests:** filters build the expected query string; card shows the "New mentor" text when `ratingCount` is 0; SlotPicker lists slots for the chosen date and disables dates without slots; BookingForm blocks submit under 10 chars, posts `{mentorId,start,goal}`, and on a 409 `slot_taken` shows the message and re-fetches slots; profile page shows reviews and the sample badge.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): mentor directory, profile and slot booking`.

### Task 13: Session room, feedback view and review

**Files:** Create `components/mentorship/{RoomView.tsx,PlaceholderCall.tsx,FeedbackPanel.tsx,ReviewForm.tsx}`, `app/(app)/mentorship/room/[id]/page.tsx`, `app/(app)/mentorship/sessions/[id]/page.tsx`, tests.

**Behaviour:** Room page (Figma `112:5415` layout): header with mentor/student names, start time, an elapsed/countdown timer driven by the server `now` from `GET /bookings/:id/room`; a **video area rendered by `video.kind`** — only `placeholder` for now: a clearly labelled panel ("Live video is coming soon") with a primary **Join via meeting link** button (opens in a new tab with `rel="noopener noreferrer"`; disabled with a hint when the link is null); **End session** button (confirm dialog) calling `POST /bookings/:id/end`, then routes the student to `/mentorship/sessions/:id` and the mentor to `/mentorship/workspace?view=log`. 409 `room_not_open` shows "This session opens at <time IST>" with a link back. Session detail page: booking summary; **FeedbackPanel** (what went well / improve / next action, suggested tasks each with an "Add to planner" button that flips to "Added ✓", "Awaiting mentor feedback" empty state; the panel is only rendered for the student/mentor/admin who got a 200); **ReviewForm** (1–5 star radio group, text, "Submit review", shown only when completed and not reviewed, with a note that the review will be public on the mentor's profile; after submit shows "Thanks — your review is public").

- [ ] **Step 1: Write failing tests:** RoomView renders the placeholder panel and the meeting-link button with `target="_blank"` and `rel` containing `noopener`; disabled button text when no link; `room_not_open` renders the opens-at message; End session asks for confirmation then posts once; FeedbackPanel adds a suggested task once and shows "Added"; ReviewForm requires stars and text, posts `{stars, body}`, shows the public notice; detail page for an uncompleted booking shows neither feedback nor review form.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): session room, feedback and review`.

### Task 14: Become a mentor and mentor workspace

**Files:** Create `components/mentorship/{ApplyForm.tsx,AvailabilityEditor.tsx,MentorUpcoming.tsx,MentorLog.tsx,FeedbackEditor.tsx,WorkspaceTabs.tsx}`, `app/(app)/mentorship/workspace/page.tsx` (the application form renders inside the `apply` tab of `app/(app)/mentorship/page.tsx`) (`?view=availability|upcoming|log`, default `upcoming`; non-mentors are redirected to `/mentorship`), tests; neutral `lib/workspace-views.ts`.

**Behaviour:** **Apply** (Figma `108:4845`): 4 steps (Profile, Expertise, Availability preview, Review) saving drafts via `PUT /mentor/application`, credentials as label + link pairs (up to 5; text says they are viewed by an admin, not auto-verified), "Submit application" → status page "Application received" (`130:11191`); statuses shown for submitted/rejected (with the admin's reason and "Apply again")/approved ("You're a mentor — open your workspace"). **Workspace:** *Availability* (weekly grid editor: add/remove windows per weekday with 15-minute selects, blocked-date list, session length 30/45/60, meeting-link field, "Save" → `PUT /mentor/availability` and `PUT /mentor/profile`, inline error for overlaps); *Upcoming* (from `GET /mentor/bookings?status=upcoming`: student name, time IST, goal, Join session button); *Log* (completed sessions with student name and goal, "Write feedback" for those without feedback, or "View feedback" once published). **FeedbackEditor** modal: three required textareas and up to 8 suggested tasks (title + optional due date), "Publish feedback" → `POST /mentor/bookings/:id/feedback`; note "Private to the student".

- [ ] **Step 1: Write failing tests:** ApplyForm validates required fields per step and posts the draft; submit disabled until complete; rejected status shows the reason and an "Apply again" action; AvailabilityEditor rejects overlapping windows inline and builds the exact `PUT` body; FeedbackEditor requires all three fields, caps tasks at 8, posts `{wentWell, improve, nextAction, tasks}`; Log shows "Write feedback" only for sessions without feedback; workspace page redirects a non-mentor.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): mentor application and workspace`.

### Task 15: Admin mentors screen

**Files:** Create `components/admin/{MentorApplicationsTable.tsx,ReviewsRemoval.tsx}`, `app/admin/mentors/page.tsx`; modify `components/AdminNav.tsx` (give the existing "Mentors" entry `href: "/admin/mentors"`, admin only); tests (extend `admin.test.tsx` patterns).

**Behaviour:** list of applications with status filter (default `submitted`), expandable row showing the applicant's full payload and credential links (opened with `rel="noopener noreferrer"`), **Approve** and **Reject** (reason textarea required) actions that update the row in place and show errors; a small "Remove a review" section on the same page takes a booking id (input + Remove button) and calls `DELETE /admin/mentors/reviews/:bookingId`; keep it minimal (design §6.4).

- [ ] **Step 1: Write failing tests:** table renders applications and filters by status; Approve posts and marks the row approved; Reject requires a reason and posts it; non-admin visiting `/admin/mentors` is redirected (reuse the Phase 1 guard pattern); review removal posts to the right path and shows a confirmation.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): admin mentor approvals and review removal`.

---

## PART C — Ship

### Task 16: End-to-end script, runbook, deploy and live verification

**Files:** Create `scripts/e2e/phase6.mjs` (Playwright, run by hand like `phase1.mjs`; reuse its helpers and README conventions, add a Phase 6 section to `scripts/e2e/README.md`), `docs/demo/phase-6.md` (demo script following design §8, demo accounts, before-demo checklist incl. setting `DEMO_MODE=true` on Render for the demo, known limits). Modify `docs/specs/PROGRESS.md`, `docs/specs/99-roadmap.md` (Phase 6 row status), create `docs/superpowers/phase-6-followups.md`.

- [ ] **Step 1:** Write `phase6.mjs`: as `student@example.com` open Mentorship, find mentor1, book the next open slot with a goal and see it in My Sessions and on the planner; open the seeded "starting soon" room and see the placeholder + meeting-link button; open a completed session, read feedback, add one suggested task, submit a review for the mentor3 session and see it on the mentor3 profile; as `student2@example.com` confirm the slot booked above no longer appears for mentor1 and the first student's feedback URL gives an error page; as `mentor1@example.com` open the workspace, see the booking, end the starting-soon session in demo mode and publish feedback with two suggested tasks; as `applicant@example.com` see "Application received", then as `admin@example.com` approve it at `/admin/mentors`, and as the applicant confirm the workspace link appears. Fail on any console error or unexpected 4xx/5xx; re-runnable (timestamped goals).
- [ ] **Step 2:** Run both full suites and both `tsc` checks green. Apply the migration and seed to the real Neon/Supabase (owner's `.env`: `pnpm --filter @upsc/api db:migrate`, then the seed CLI), set `DEMO_MODE=true` on the Render service, run `./scripts/deploy.sh` → must end with `SMOKE OK`. Extend `scripts/smoke.sh` with `GET /mentors` returning 401 without a token (the route exists and is guarded).
- [ ] **Step 3:** Run `phase6.mjs` against the live Vercel URL; fix findings (new commits, redeploy) until it passes twice in a row.
- [ ] **Step 4:** Visual check of the directory, profile with slot picker, room, feedback and workspace against the Figma nodes listed in Tasks 11–14 (note intentional differences in `phase-6-followups.md`).
- [ ] **Step 5:** Write `docs/demo/phase-6.md`; update PROGRESS and roadmap; commit `docs: Phase 6 demo runbook and status`.

---

## Self-review notes (author)
- **Spec coverage (design doc):** goals 1 → Tasks 3, 14, 15; 2 → Tasks 5, 12; 3 → Tasks 2, 4, 6, 12; 4 → Tasks 7, 13; 5 → Tasks 8, 9, 13; 6 → Tasks 4, 6, 14; demo script → Tasks 10, 16; §6.7 calls (no session types, demo mode, completion on read, seeded sign-in) → Tasks 1, 6, 7, 10. Deliberate cuts are in "Out of scope".
- **Type/name consistency:** `generateSlots` (Task 2) is used by `MentorsService.slotsFor` (Task 5) and `BookingsService.create` (Task 6); `BookingView.roomOpensAt` (Task 6) is used by the room (Tasks 7, 13); `SuggestedTask`/`ApplicationPayload` are defined in Task 1's schema file and used by Tasks 3 and 8; `TasksService.create` (existing, Phase 1) is called by Tasks 6 and 8; `VIDEO_PROVIDER` (Task 7) is consumed only inside the bookings module; `config.demoMode` (Task 1) is read in Task 7.
- **My calls here (owner may override):** no buffer between slots; slot windows are 15-minute aligned; session lengths limited to 30/45/60; credentials are label + link pairs (no file storage exists yet); admin review removal is by booking id on the mentors admin page; reviews show the student's first name only; tab names follow Figma (`My Sessions`, `Find Mentors`, `Session History`, `Become a Mentor`).
