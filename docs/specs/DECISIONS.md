# Decisions log

Single source of truth for product decisions made with the owner, and for calls made by the spec author. Update this file whenever a decision is made or reversed.

## Decided by the owner (conversation of 2026-10-26/27)

| # | Decision | Source |
|---|----------|--------|
| D1 | Product is an AI-first UPSC (Indian civil services) preparation platform for aspirants: daily planner, current affairs mapped to the real syllabus, AI MCQs, AI Mains evaluation, notes, revision, forum, mentorship. | Owner |
| D2 | Scope of the spec set = **full platform**, not only what is drawn in Figma. Gaps are designed by the spec author and marked `[PROPOSED]`. | Owner |
| D3 | Admin side is required; **minimal feature set for now**. | Owner |
| D4 | All Figma "Demo / Illustrative" labels, sample mentors, ratings and streaks are **placeholder only**. Specs describe real data. | Owner |
| D5 | **Lesson content** is authored by the owner's team and **uploaded via the admin console**. | Owner |
| D6 | **Daily news/current-affairs articles are pushed** into the platform by a **separate service** (to be built separately). This platform exposes an ingestion API; it does not scrape. | Owner |
| D7 | **Practice questions come from both** an admin-uploaded question bank **and** AI generation. | Owner |
| D8 | **AI evaluates Mains answers** (in addition to mentor and peer review, which stay distinct). | Owner |
| D9 | **Mentorship can be paid or free**: mentors set their own price (including free). Platform handles payment. | Owner |
| D10 | **Web only for v1**; a mobile app may follow later. Backend is API-first. | Owner |
| D11 | **English only for v1**; i18n-ready structure, other languages later. | Owner |
| D12 | Monetisation = **subscription with free and paid tiers**. Which feature sits in which tier is **undecided**; specs gate features by configurable entitlements. | Owner |
| D13 | Tech stack: the author proposes a sensible default (see `01-architecture.md`). | Owner |
| D14 | Project folder is `/Users/gagan-home-mac/Documents/GitHub/upsc`. Specs live in `docs/specs/`. | Owner |
| D15 | Owner confirmed the specs "look fine" (first-draft approval; spec details may still change). | Owner 2026-10-27 |
| D16 | **Learn is built last** (Phase 8); earlier phases use seeded dummy data in the real schema. | Owner |
| D17 | Solo developer now; team will grow later. Keep the **earlier stack: Next.js frontend + NestJS modular monolith** (A1/A2 unchanged). | Owner |
| D18 | **Neon Postgres, no Redis for now.** Jobs/queues via Postgres (e.g. pg-boss); quotas/counters in Postgres tables; Redis re-introduced when scale demands. | Owner |
| D19 | Demo hosting = simplest free stack; **one manual deploy per day**; **no CI/CD yet** (added in pre-launch phase). | Owner |
| D20 | **Payments, subscriptions billing and live video are deferred** (Phase 9). Demo mentorship is free with a pasted meeting link. | Owner |
| D21 | Phase order: 0 Demo shell → 1 Plan & practise → 2 Current affairs & Notes → 3 AI core → 4 Mains/revision/progress → 5 Community → 6 Mentorship (free) → 7 Mocks & reference → 8 Learn → 9 Pre-launch. See `99-roadmap.md` §2. | Owner (stack/deferrals); author (ordering within) |
| D22 | **Authentication via Supabase Auth** (email/password + Google); Neon stays the app database; API verifies Supabase JWTs and keeps roles in its own `identity.users` table. Replaces self-built sessions/Argon2id/Google OAuth from spec 02 for v1. | Owner suggestion; author recommended auth-only (not Supabase DB) |
| D23 | **Mentor vetting is a simple admin approval screen for now** (approve / reject with a reason). No automated credentials verification; uploaded credentials are stored and viewable by the admin only. Resolves O3 for Phase 6. | Owner 2026-11-28 |
| D24 | **In-platform live video is the end goal** (LiveKit, Phase 9), but Phase 6 builds the full mentorship flow around a **session room page with a placeholder call area** (+ "join via meeting link" fallback) behind a small video-provider interface, so LiveKit is a swap, not a rebuild. After each session: **student rates/reviews the mentor and the mentor gives written feedback to the student** (both). **Student reviews are public** (shown on the mentor profile); **mentor feedback to the student is private** (student + mentor + admin only). Refines D20. | Owner 2026-11-28 |
| D25 | **Cancellation, rescheduling and no-show policy for mentor sessions is deferred** (Phase 9 / pre-launch backlog). Phase 6 booking: mentor sets weekly availability, student picks a slot Calendly-style, slot is held on booking, times in IST. | Owner 2026-11-28 |
| D26 | **Pre-session preparation (student shares goals/questions/materials with the mentor) is out of Phase 6**; backlog item. | Owner 2026-11-28 |
| D27 | **Notes v2.** A note has **no type** (typed text and saved lesson passages mix freely). Notes are made of **sections** (≤50, each with its own autosave and version). A passage saved from a lesson is an immutable quote plus a provenance snapshot (subject, topic, lesson, lesson section) shown as a read-only card; it can be checked against the lesson and updated or kept. **No download/export** for now. `GET /notes` lists all non-trashed notes. Search is **word-level** (whole word, prefix, stem, phrase; no typo or inside-word matching) over note titles, section titles, section text, saved passages and lesson text, and every hit says where it comes from. Handwritten/OCR and annotations are deferred. Postgres full-text search is enough at this scale (no Elasticsearch). | Owner 2026-12-19 |
| D28 | **Revision v1.** Cards are **question/answer, fill-the-blank and mistake**, made by the student or suggested by **rules (no AI)**; suggestions are drafts the student confirms, so nothing is scheduled silently. The one exception is the **mistake card**, created automatically from a wrong or guessed practice answer (1, 3, 7 days). Scheduler is SM-2-style, **whole days in the student's time zone**, 4 ratings (Forgot / Partly / Remembered / Easy), **30 reviews and 10 new cards per day** (changeable in Settings). Answers are idempotent by client sequence and kept on the device when offline. Trends need **20 reviews** before showing percentages and use the `revision.basic` key (no separate analytics key yet). Reminder time is stored, not delivered. | Owner 2026-12-27 |

## Calls made by the spec author (owner has not confirmed; challenge freely)

| # | Call | Reason |
|---|------|--------|
| A1 | Stack: Next.js (TypeScript) + NestJS modular monolith + PostgreSQL/pgvector + Redis (deferred, D18) + S3-compatible storage; auth via Supabase (D22); Claude API behind an internal AI gateway; Razorpay for payments/payouts; LiveKit for live sessions. | Single language, fast to build, India-friendly payments, clear path to extract services later. |
| A2 | Modular monolith first, not microservices. | Small team, one deployable, strict module boundaries keep extraction possible. |
| A3 | Entitlements are data (plan -> feature keys + quotas), checked in one place. | Plan tiers are undecided (D12). |
| A4 | Platform fee on paid mentor sessions is a configurable percentage, default to be set by owner. | Not discussed. |
| A5 | Roles: `student`, `mentor`, `moderator`, `content_editor`, `admin`. A user can be student and mentor. | Figma shows a "Mentor workspace" next to the student view and a moderation queue. |
| A6 | Phase 1: practice subjects are Prelims GS-I syllabus child nodes (level 3: Indian Polity, History, Geography, Economy, Environment, Science & Technology; CSAT keeps its own node); a question belongs to one node. | Catalog subjects overlap Mains nodes and would have merged subjects in the builder (ruling R13). |
| A7 | Phase 1: the starter plan is rule-based (no AI); recurring tasks are out of scope. | AI planning is Phase 3. |
| A8 | Phase 1: marking default for GS Paper I is +2 correct / −0.66 wrong / 0 skipped, stored per session so it can change; learning mode shows accuracy only. | Owner said "defaults"; configurable by design. |
| A9 | Phase 1: all seeded questions are labelled "Sample question" (never PYQs); exam-date countdowns are labelled "Illustrative"; "How others answered" needs ≥ 100 first attempts. | Honesty about content that is not yet real. |

## Open decisions (need the owner; not blocking spec drafts)

| # | Question | Blocks |
|---|----------|--------|
| O1 | Which features are free vs paid, and the quota numbers? | 03, all gated features |
| O2 | Platform fee % and payout schedule for mentors; refund policy for cancelled/no-show sessions. | 17 |
| O3 | ~~Are mentors vetted manually by admin only, or also by credentials checks?~~ **Resolved: see D23** (admin approval only for now; revisit credentials checks pre-launch). | 16, 18 |
| O4 | Is the All-India mock test series scheduled by admin only, and is it paid? | 08 |
| O5 | Data/legal: copyright/licensing for article text from The Hindu / Indian Express / PIB is owned by the separate news service, not this platform. Confirm. | 06 |
| O6 | Brand name and domain (Figma uses "AI UPSC" as a working name). | 00, 02 |
| O7 | Offline reading: what exactly is downloadable and for which plan? (Figma has offline frames.) | 13, 06 |
| O8 | Hindi and other languages: planned timing. | future |
| O9 | Who supplies/licences Magazines & Resources and Acts & Bills content (admin upload vs separate feed)? Reuse terms for official sources. | 07 |
