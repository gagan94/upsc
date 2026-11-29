# Phase 6 follow-ups (Mentorship)

Deferred items from the task reviews (ledger: `.superpowers/sdd/2026-11-28-phase-6-mentorship/progress.md`). None blocks the demo. Items marked **triage** were flagged for the final review.

## Deferred by design (not bugs)

- **Cancel, reschedule, no-show (D25):** booking lifecycle is only `confirmed → completed`.
- **Pre-session preparation (D26):** no prep step before a session.
- **Payments, prices, payouts (spec 17):** every session is free; no prices or "verified" badges anywhere.
- **Real video:** the room shows a placeholder plus the mentor's meeting link. Swap in LiveKit (or similar) by implementing another `VideoProvider`; the web already renders unknown `video.kind` with a safe fallback.
- **Notifications:** no email, in-app or calendar (ICS) notices for bookings, feedback or approval.

## API

- **triage, recommended before production:** booking overlap check is check-then-insert, so overlapping bookings with different start times are not race-safe on real Postgres if a mentor edits `sessionMinutes` or availability concurrently. Fix with `SELECT ... FOR UPDATE` on `mentor_profiles`, a per-mentor advisory lock, or a gist exclusion constraint.
- **triage:** re-seeding resets the approved applicant's `mentor` role to `['student']` (seedIdentity upserts roles) while the mentor profile stays; `deploy.sh` seeds on every deploy. Do not overwrite roles for existing users.
- Seed rows overwrite demo edits to mentor profiles; stale comment about row-move ordering in `seed-mentorship.ts`; some seed spec tests are order-dependent.
- `slot_taken` vs `slot_unavailable` is misreported for off-grid starts that overlap a booking; the overlap test asserts only 409, not the code.
- `settleDue` writes on reads (booking reads settle overdue sessions).
- Availability blocks: a calendar-invalid date (for example 2026-02-30) passes the regex and is dropped or may reach the DB; add a calendar-validity refine. Blocks are unbounded on read.
- Application: first-draft insert unique violation (double click) returns an unmapped 500; `UPDATE users` rowcount unchecked in approve; `listForAdmin` without a status filter exposes drafts (the UI always filters by `submitted`); unused `ex` param in `latest()`.
- `GET /mentors/:id/slots` runs the full `profile()` just to 404; `nextSlot` costs about 4 queries per card (up to 20 per page); average rating is rounded in JS, not SQL.
- Feedback: `.catch(() => null)` in `feedback.service.ts` (planner lookup) swallows all errors, narrow to AppError 404; adding a suggested task after the student deleted the planner task returns 409 `conflict` (undocumented); `tx as unknown as Db` double cast; add/read do not settle.
- Rooms: extra query for the meeting link; module provider formatting.
- Test gaps: exact 10-minute room boundary, concurrent end, review order and cap, page disjointness, `q` with `%`/`_`, some student-403 routes, redundant read in `saveProfile`, unused `void s1; void dayRange;` in a spec.
- Reviews: `remove()` does select then update (safe); spec hedges `?? p.body.ratingAvg` and `undefined as never`.

## Web

- `formatSessionTime` throws on an invalid ISO string; history page test only asserts the URL.
- Slot picker: slot button names lack the date; day strip is memoised at mount (stale after IST midnight); old slots show while reloading after a 409; paging weeks keeps the previous day's slot list; goal counter shows untrimmed length; busy guard is state, not a ref; weak negative assertion (`/meet\.|₹|price/`) in the profile page test.
- Room and feedback: meeting link `href` has no `https://` scheme check (defence in depth); an admin viewer sees add/review controls (gate on `booking.student.id === me`); focus is lost when ReviewForm is replaced by the banner; `/me` 404 should `notFound()`; no test for `room_not_open` without `opensAt`.
- Mentor workspace: availability save message is misleading if the profile PUT fails after the availability PUT succeeded (retry is safe); past blocks are dropped silently on load; `already_published` flips the row without a message; tag/language count limits are not client-validated; a credential with a link but no label gives a generic 400; a due-dated task without a title is silently dropped; weak "keeps submit disabled" test; `ApplyForm.tsx` is large (249 lines).
- Admin: a reject failure is shown on the row, hidden behind the modal; `aria-controls` points at a conditionally rendered panel; `selectOptions` shim logs an `act()` warning; double-click test may pass on the disabled attribute alone.
- Planner and bookings: a booking creates a planner task "Mentor session with <mentor>" (source `manual`); it stays open/overdue after the session ends, and rescheduling it in the planner does not move the booking. Seeded bookings have no planner task (the seed inserts them directly).
