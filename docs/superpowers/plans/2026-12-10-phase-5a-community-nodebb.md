# Phase 5a — Community on NodeBB (separate service, themed to our UX)

> **Status: DRAFT for owner approval (2026-12-10). No product code until the owner approves this plan and answers the open questions** (project rule in `CLAUDE.md`). Nothing here is built. Decision D27 records the choice of NodeBB.

**Goal:** Students open **Community** from the app and land in a forum that looks like the app, already signed in under an anonymous handle. They browse seeded communities (Polity, Economy, History, Environment, Prelims, Mains, Preparation strategy), ask doubts and mark an accepted answer, vote helpful, save and report. Moderators work the flag queue; an app-side restriction (ban) is enforced in the forum. The global search "Forum" tab works.

**Architecture:** NodeBB (GPL-3.0) runs as its **own service** on its own subdomain and database; our NestJS API stays the source of truth for identity, roles and restrictions. Three thin bridges, all ours: (1) a **login handoff** (short-lived signed token minted by our API, consumed by a small NodeBB plugin, so no shared cookie is needed); (2) a **sync job** that pushes role and restriction changes to NodeBB through its write API; (3) a **read API client** for the Home widget and search. Our code never imports NodeBB code, so the app stays closed. NodeBB customisation = our **theme package** (child of the default theme) + our **plugins**; no edits to NodeBB core.

**Tech stack:** NodeBB (current stable, Node >= 22; Postgres or Redis/Mongo as store, to confirm in the spike), plugins `nodebb-plugin-question-and-answer`, `nodebb-plugin-write-api`, our `nodebb-theme-upsc` and `nodebb-plugin-upsc-sso`. App side: one NestJS module `community` (token, sync, read client) and a few Next.js pages/links.

**Specs:** `docs/specs/15-forum-community.md` (FR-15-01…04, 10–15, 50–55 only, delivered through NodeBB features), `18` (moderator roster), `03` (restrictions override entitlements), `04` (search tab).

## Global constraints
- NodeBB **core stays unmodified**. All changes live in `community/nodebb/` of this repo (theme, plugins, config, seed script) so an upgrade is a version bump plus a smoke test.
- **Handles only:** forum usernames are generated handles (e.g. `aspirant-4821`), never real names or emails; the email sent to NodeBB is an alias, not the user's address.
- **Identity stays in the app:** deleting or banning a user in the app is mirrored to NodeBB (ban, anonymise on delete). A restricted user cannot post (spec 03 FR-03-14).
- **Exam-scoped from day one:** every community is a NodeBB category under a parent category per exam (`UPSC` now) so a second exam adds a parent, not a new system. Forum config and seed live under an `exam` key.
- No secrets in the repo; shared secrets via env (`COMMUNITY_SSO_SECRET`, `NODEBB_API_TOKEN`, `COMMUNITY_URL`). The handoff token is single-use, expires in 60 s and carries only user id, handle, alias email, roles.
- Tests: API sync/token logic has unit and e2e tests with a fake NodeBB client; the NodeBB plugin has its own unit tests; a Playwright scenario covers the full path. Visual changes are compared with Figma `108:5339`, `108:5841`, `108:6316`, `128:7759` and recorded in a follow-ups file.
- Out of scope in 5a: study circles, peer review, private messaging (NodeBB chat stays **disabled**), AI screening and similar-post suggestions, notifications to the app bell, reputation badges, mentor badge.

## Open questions (defaults will be built unless you answer otherwise)
1. **Hosting:** NodeBB needs a small always-on server. Default: a free always-on VM if one is available to you, otherwise a ~USD 5/month VPS; decided in Task 1 from measured memory use.
2. **Custom domain:** the forum should be `community.<your domain>`. Default: buy a domain now (the app currently lives on `vercel.app` and `onrender.com`). The handoff design works without shared cookies, but a single domain makes the look and sign-out much cleaner.
3. **Handle rule:** default generated handles, editable once. Alternatives: real names (not recommended, spec 15 O-list).
4. **Legal check** of GPL-3.0 use and of UGC takedown duties (IT Rules 2021) before launch (default: before any public launch, not before the demo).
5. **NodeBB chat** stays off in 5a (default), since the spec's message-request rules are not met by it.

## Tasks

### Task 1: Spike and decisions (1–2 days, throw-away branch `spike/nodebb`)
- [ ] Run NodeBB locally (Docker Compose, Node 22) with the store you intend to use; record RAM at idle and under a simple load.
- [ ] Install Q&A, write-api and a theme override; confirm: Q&A "solved" works, a category can hold the flair-like tags (Doubt, Discussion, Resource, Answer Review), the write API can create/ban a user.
- [ ] Prove the **handoff**: a throw-away plugin that accepts a signed token on `/auth/upsc?token=…` and creates the session, with no shared cookie, across two different origins.
- [ ] Confirm hosting choice from the numbers and write `docs/superpowers/phase-5a-spike.md` (findings, chosen store, host, monthly cost, any blocker). **Stop and report to the owner before Task 2.**

### Task 2: Hosting, repo layout and deploy
- [ ] `community/nodebb/` with pinned NodeBB version, `config` template, plugin and theme folders, `docker-compose.yml` for local, deploy script and runbook; env vars declared (no values) in `.env.example`.
- [ ] Production instance with HTTPS on the chosen subdomain, backups of the NodeBB database, a health check added to `scripts/smoke.sh` (forum URL returns 200, optional).

### Task 3: Login handoff and identity mapping
- [ ] API module `community`: `POST /community/session` (auth required, entitlement `forum.read`) returns a signed single-use token (HMAC, 60 s, jti stored) and the target URL; handle generation and storage (`community.handles`), alias email, role mapping (admin → NodeBB admin, moderator roster → moderators).
- [ ] Plugin `nodebb-plugin-upsc-sso`: verifies the token, creates or updates the user by our user id, sets the handle, creates the session; rejects reuse, expiry, bad signature. Sign-out in either place ends both (logout link back to the app).
- [ ] Web: "Community" in the sidebar becomes a link that calls the endpoint and redirects; loading and error states; opens in the same tab.
- [ ] Tests: token unit tests, replay rejection, role mapping, a 401 for anonymous, a plugin test, one cross-origin e2e.

### Task 4: Communities, tags and rules (seed)
- [ ] Seed script (idempotent) creating the parent category `UPSC` and the seven communities with descriptions, rules, privileges (members read and post; guests read-only where public), tags (Doubt, Discussion, Resource, Answer Review), and Q&A enabled on doubt posts.
- [ ] Sample threads and replies, labelled as samples, so the demo is not empty.

### Task 5: Theme `nodebb-theme-upsc`
- [ ] Child of the default theme; colours, type scale, radii and spacing taken from `apps/web` tokens; app-style top bar with links back to Home/Practice/Notes/Current Affairs; feed tabs (Latest, Top, Unanswered), community side list; thread page with accepted-answer highlight; compose page.
- [ ] Mobile layout at 390 px; keyboard focus and contrast checked; no overrides of core templates beyond the theme.
- [ ] Figma comparison and a follow-ups note for intentional differences.

### Task 6: Restrictions, roles and deletion sync
- [ ] Sync service (pg-boss job + immediate call on change): app restriction (post/reply/all, duration) → NodeBB ban or posting-privilege group; lift on expiry; role changes; account deletion → anonymise.
- [ ] Admin screen additions: community moderator roster management (extends `/admin`), restriction list; audit rows for every sync action.
- [ ] Tests with a fake NodeBB client for success, retry on failure and idempotency.

### Task 7: App integrations (read side)
- [ ] Read client for NodeBB (server-side, token never sent to the browser): latest doubts and unanswered counts.
- [ ] Home card "From the community" (latest doubts) and the **Forum tab** of global search (currently disabled "Coming soon"), results link into the forum.
- [ ] Tests for the client (fake NodeBB), the card states (empty, error) and the search tab.

### Task 8: Moderation and abuse basics
- [ ] Configure NodeBB flags and the post queue for new accounts; report reasons aligned with spec 15 (Harassment, Spam, Misinformation, Off-topic, Self-harm, Other); first-post and link limits for new users; rate limits.
- [ ] Moderator guide and a short "Community rules" page linked from the theme.

### Task 9: End-to-end, runbook and status
- [ ] `scripts/e2e/phase5a.mjs`: log in as student, open Community, land signed in, post a doubt, reply as student2, accept the answer, report, ban from the admin screen, verify student can no longer post; plus forum tab search.
- [ ] `docs/demo/phase-5a.md` (accounts, deploy and env steps, known limits), followups, PROGRESS and roadmap updates. Live run is batched with the final test pass (owner decision, 2026-12-09).

## Risks
- **Hosting and domain** may add cost and a manual step (Q1, Q2); mitigated by the spike.
- **Theme upkeep:** each major NodeBB release may need theme fixes; mitigated by pinning the version and keeping overrides small.
- **Two sources of truth** for bans and roles; mitigated by one-way sync (app wins) and audit rows.
- **GPL-3.0:** fine while the code is only run for your own users; revisit before sharing with others (D27).
