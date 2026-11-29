#!/usr/bin/env node
// Phase 6 click-through: Mentorship (Playwright, Node ESM). Run by hand against a deployed site:
//   DEMO_PASSWORD=... PLAYWRIGHT_DIR=/path/to/dir/with/node_modules node scripts/e2e/phase6.mjs \
//     --base-url https://<web-url> --out ./e2e-out
// See scripts/e2e/README.md. Reads DEMO_PASSWORD from the environment only and never prints it.
//
// Needs the Phase 6 seed (mentor1..3, student2, applicant) and DEMO_MODE=true on the API (so the "starting soon"
// session can be ended before its start time). Run it right after a fresh seed for the full flow; on re-runs the
// steps whose seeded data was already consumed (starting-soon session, pending application, unreviewed session)
// say so in the summary and are skipped instead of failing.
//
// Flags: --base-url <url> (required) --out <dir> (default ./e2e-out) --dry-run (print the plan, run nothing)
//        --only a,b,c,d,e,f (run only these scenarios) --headed --skip-warmup
//
// Failure rule for EVERY step: any uncaught page error, any console.error, or any HTTP >= 400 response from the
// app's own origin that is not on that step's explicit `expect` list fails the step. A failing step takes a
// screenshot; the run continues with the next step/scenario and exits 1 if anything failed.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d;
};
const DRY = flag("dry-run");
const BASE = (opt("base-url", "") || "").replace(/\/+$/, "");
const OUT = path.resolve(opt("out", "./e2e-out"));
const ONLY = (opt("only", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const HEADED = flag("headed");
const PASSWORD = process.env.DEMO_PASSWORD ?? "";
const STAMP = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14); // e.g. 20261030153045


const redact = (s) => {
  let out = String(s ?? "");
  if (PASSWORD) out = out.split(PASSWORD).join("[redacted]");
  return out;
};
const log = (...a) => console.error(redact(a.join(" "))); // progress goes to stderr; stdout is the JSON summary only

// ---------- tiny assertion helpers (no @playwright/test dependency) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, timeout = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for: ${what}${last ? ` (${last.message})` : ""}`);
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
};
const see = (loc, what) => loc.first().waitFor({ state: "visible" }).catch(() => {
  throw new Error(`Not visible: ${what}`);
});
const gone = (loc, what) => loc.first().waitFor({ state: "hidden" }).catch(() => {
  throw new Error(`Still visible: ${what}`);
});
const heading = (page, name, level = 1) => page.getByRole("heading", { name, level, exact: typeof name === "string" });
/** The app shows these when a server load fails; none of them may appear on a healthy page. */
async function noErrorPanel(page) {
  const bad = page.getByText(/We couldn.t load|Something went wrong|Couldn.t load your session/);
  if ((await bad.count()) > 0) {
    // Only read the text when a panel exists (innerText on an empty locator waits for the timeout).
    const text = (await bad.first().innerText()).slice(0, 80);
    assert(false, `error panel on ${new URL(page.url()).pathname}: "${text}"`);
  }
}
/** Clicks a toggle chip only when it is not already on (keeps re-runs idempotent). */
async function ensurePressed(loc) {
  if ((await loc.getAttribute("aria-pressed")) !== "true") await loc.click();
  assert((await loc.getAttribute("aria-pressed")) === "true", "toggle chip did not turn on");
}
const respondsTo = (page, method, re, timeout = 20000) =>
  page.waitForResponse((r) => (Array.isArray(method) ? method : [method]).includes(r.request().method()) && re.test(r.url()), { timeout });

// ---------- scenario registry ----------
/** @type {{id:string,title:string,steps:{name:string,critical?:boolean,expect?:{status:number,url?:RegExp}[],run:Function}[]}[]} */
const SCENARIOS = [];
function scenario(id, title, build) {
  const steps = [];
  const api = { step: (name, run, o = {}) => steps.push({ name, run, ...o }) };
  build(api);
  SCENARIOS.push({ id, title, steps });
}

// ---------- login helper ----------
async function login(page, email) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL(/\/(home|onboarding)(\/|\?|$)/, { timeout: 90000 }); // first call may wake the free-tier API
}

// ---------- Phase 6 constants and shared state ----------
const ACCOUNTS = {
  student: "student@example.com",
  student2: "student2@example.com",
  mentor1: "mentor1@example.com",
  applicant: "applicant@example.com",
  admin: "admin@example.com",
};
const MENTOR1 = "Ananya Sharma";
const MENTOR3 = "Meera Iyer";
const APPLICANT = "Applicant One";
const SOON_GOAL = "Review my Polity answer-writing approach"; // seeded "starting soon" booking (mentor1)
const FEEDBACK_GOAL = "Federalism answer structure"; // seeded completed session with feedback (mentor1)
const REVIEW_GOAL = "Essay structure feedback"; // seeded completed session without a review (mentor3)
const DEMO_HINT = "Set DEMO_MODE=true on the API (Render) and re-seed right before the run; see docs/demo/phase-6.md.";

/** Values carried between scenarios in one run. */
const shared = { bookedStartAt: null, bookedDate: null, bookedTime: null, feedbackPath: null, soonEnded: false, applicantAlreadyMentor: false, approved: false };

const reNotFound = [{ status: 404 }];

/** Clicks the first enabled date in the slot strip (paging forward if needed), then the first open time. */
async function pickFirstSlot(page) {
  const dates = page.getByRole("group", { name: "Pick a date" });
  await see(dates, "slot date strip (mentor has open slots)");
  for (let pg = 0; pg < 3; pg++) {
    const enabled = dates.getByRole("button").and(page.locator(":not([disabled])"));
    if ((await enabled.count()) > 0) {
      const dateBtn = enabled.first();
      const dateLabel = await dateBtn.getAttribute("aria-label");
      await dateBtn.click();
      const times = page.getByRole("group", { name: "Open times (IST)" });
      await see(times, "open times for the chosen date");
      const timeBtn = times.getByRole("button").first();
      const timeLabel = (await timeBtn.innerText()).trim();
      await timeBtn.click();
      return { dateLabel, timeLabel };
    }
    const next = page.getByRole("button", { name: "Next 7 days" });
    if (await next.isDisabled()) break;
    await next.click();
  }
  throw new Error("no open slot found for the mentor in the next 14 days (is the seed applied?)");
}

async function openMentorProfile(page, name) {
  await page.goto("/mentorship?tab=mentors");
  await see(page.getByRole("list", { name: "Mentors" }), "mentor directory list");
  await page.getByRole("link", { name: `View profile of ${name}` }).click();
  await see(heading(page, name), `${name} profile heading`);
}

/** The card (li) in a sessions list that shows `goal`. */
const cardWithGoal = (page, goal) => page.getByRole("listitem").filter({ hasText: goal });

// =====================================================================================
// (a) student: find mentor1, book, sessions, room, feedback, review
// =====================================================================================
scenario("a", "Student: find a mentor, book, join the room, read feedback, review", (s) => {
  const goal = `E2E goal ${STAMP}: practise Polity answer structure`;
  const reviewText = `E2E review ${STAMP}: clear and practical.`;

  s.step("log in as student", async ({ page }) => {
    await login(page, ACCOUNTS.student);
  }, { critical: true });

  s.step("Find mentors lists the three sample mentors with the Sample profile badge", async ({ page }) => {
    await page.goto("/mentorship?tab=mentors");
    await see(heading(page, "Mentorship"), "Mentorship heading");
    const list = page.getByRole("list", { name: "Mentors" });
    await see(list, "mentor directory list");
    await noErrorPanel(page);
    for (const n of [MENTOR1, MENTOR3]) await see(list.getByRole("heading", { name: n }), `${n} card`);
    await see(list.getByText("Sample profile", { exact: true }), "Sample profile badge");
  }, { critical: true });

  s.step("book the first open slot of mentor1 with a goal", async ({ page }) => {
    await openMentorProfile(page, MENTOR1);
    const picked = await pickFirstSlot(page);
    shared.bookedDate = picked.dateLabel;
    shared.bookedTime = picked.timeLabel;
    await page.getByLabel("Session goal (required)").fill(goal);
    await see(page.getByText("Review and confirm"), "booking summary");
    const booked = respondsTo(page, "POST", /\/bookings$/);
    await page.getByRole("button", { name: "Confirm booking", exact: true }).click();
    const bookedRes = await booked;
    assert(bookedRes.status() === 201, "POST /bookings did not return 201");
    shared.bookedStartAt = (await bookedRes.json()).booking.startAt;
    await page.waitForURL(/\/mentorship\?tab=sessions&booked=1/);
    await see(page.getByText("Session booked!"), "booked banner");
    return picked;
  }, { critical: true });

  s.step("the new booking shows in My sessions", async ({ page }) => {
    await page.goto("/mentorship?tab=sessions");
    await see(cardWithGoal(page, goal), "booked session card");
    await see(cardWithGoal(page, goal).getByText(MENTOR1), "mentor name on the card");
  });

  s.step("the booked session appears in the planner as a Mentor session", async ({ page }) => {
    assert(shared.bookedStartAt, "no booking start time captured");
    const istDate = new Date(Date.parse(shared.bookedStartAt) + 330 * 60_000).toISOString().slice(0, 10);
    await page.goto(`/planner?view=week&date=${istDate}`);
    await see(page.getByText(`Mentor session with ${MENTOR1}`).first(), "booked session task in the planner week");
    return { istDate };
  });

  s.step("open the starting-soon room: placeholder call and meeting-link button", async ({ page }) => {
    await page.goto("/mentorship?tab=sessions");
    const card = cardWithGoal(page, SOON_GOAL);
    if ((await card.count()) === 0) {
      log("  starting-soon session is not in Upcoming (already ended in an earlier run, or not seeded): skipping");
      return { note: "starting-soon session already consumed; skipped" };
    }
    await card.getByRole("link", { name: "Join session" }).click();
    await page.waitForURL(/\/mentorship\/room\//);
    const closed = page.getByRole("heading", { name: /This session (opens at|hasn.t opened yet)/ });
    if ((await closed.count()) > 0) throw new Error(`room is not open yet. ${DEMO_HINT} (Or re-seed: the starting-soon booking is created at now+5 min.)`);
    await see(heading(page, "Session room"), "Session room heading");
    await see(page.getByRole("heading", { name: "Live video is coming soon" }), "placeholder video area");
    await see(page.getByRole("link", { name: "Join via meeting link" }), "Join via meeting link button");
    await see(page.getByRole("timer"), "room timer");
  });

  s.step("History: open a completed session, read the feedback, add one suggested task", async ({ page }) => {
    await page.goto("/mentorship?tab=history");
    const card = cardWithGoal(page, FEEDBACK_GOAL);
    await see(card, "completed session with feedback");
    await see(card.getByText("Feedback available"), "Feedback available badge");
    await card.getByRole("link", { name: "View details" }).click();
    await page.waitForURL(/\/mentorship\/sessions\//);
    shared.feedbackPath = new URL(page.url()).pathname;
    await see(heading(page, "Session summary"), "Session summary");
    await see(page.getByRole("heading", { name: "Mentor feedback" }), "Mentor feedback panel");
    await see(page.getByRole("heading", { name: "What went well" }), "What went well");
    await see(page.getByRole("heading", { name: "Suggested tasks" }), "Suggested tasks");
    const add = page.getByRole("button", { name: "Add to planner", exact: true });
    if ((await add.count()) === 0) {
      log("  every suggested task is already in the planner (earlier run): skipping the add");
      return { note: "suggested tasks already added earlier" };
    }
    const added = respondsTo(page, "POST", /\/feedback\/tasks\/[^/]+\/add$/);
    await add.first().click();
    assert((await added).ok(), "add-to-planner request failed");
    await see(page.getByRole("button", { name: "Added ✓" }), "Added confirmation");
  });

  s.step("the added task is in the planner", async ({ page }) => {
    await page.goto("/planner?view=backlog");
    await see(heading(page, "Backlog", 2), "backlog heading");
    await see(page.getByText("Rewrite one answer using the suggested structure").first(), "suggested task in the planner");
  });

  s.step("review the mentor3 session and see the review on mentor3's profile", async ({ page }) => {
    await page.goto("/mentorship?tab=history");
    const card = cardWithGoal(page, REVIEW_GOAL);
    await see(card, "completed mentor3 session");
    await card.getByRole("link", { name: "View details" }).click();
    await page.waitForURL(/\/mentorship\/sessions\//);
    await see(heading(page, "Session summary"), "Session summary");
    const submit = page.getByRole("button", { name: "Submit review", exact: true });
    if ((await submit.count()) === 0) {
      log("  mentor3 session already reviewed (earlier run): checking the profile only");
    } else {
      await page.getByRole("radio", { name: "5 stars" }).check();
      await page.getByLabel("Your review").fill(reviewText);
      const sent = respondsTo(page, "POST", /\/bookings\/[^/]+\/review$/);
      await submit.click();
      assert((await sent).status() === 201, "POST review did not return 201");
      await see(page.getByText("Thanks — your review is public"), "review thanks banner");
    }
    await openMentorProfile(page, MENTOR3);
    const reviews = page.getByRole("list", { name: "Reviews" });
    await see(reviews, "reviews list on mentor3's profile");
    await see(reviews.getByRole("listitem"), "at least one public review on mentor3's profile");
  });
});

// =====================================================================================
// (b) student2: the booked slot is gone; another student's feedback is not visible
// =====================================================================================
scenario("b", "Second student: booked slot hidden, no access to someone else's feedback", (s) => {
  s.step("log in as student2", async ({ page }) => {
    await login(page, ACCOUNTS.student2);
  }, { critical: true });

  s.step("the slot booked by student no longer appears for mentor1", async ({ page }) => {
    if (!shared.bookedDate || !shared.bookedTime) {
      log("  scenario a did not book a slot in this run: skipping");
      return { note: "no booking made in this run; skipped" };
    }
    await openMentorProfile(page, MENTOR1);
    const dates = page.getByRole("group", { name: "Pick a date" });
    await see(dates, "slot date strip");
    for (let pg = 0; pg < 3; pg++) {
      const btn = dates.getByRole("button", { name: shared.bookedDate, exact: true });
      if ((await btn.count()) > 0) {
        if (await btn.isEnabled()) {
          await btn.click();
          const times = page.getByRole("group", { name: "Open times (IST)" });
          await see(times, "open times for that date");
          const clash = times.getByRole("button", { name: shared.bookedTime, exact: true });
          assert((await clash.count()) === 0, `slot ${shared.bookedDate} ${shared.bookedTime} is still offered to student2`);
        } // a disabled date has no slots left at all: also fine
        return { checked: `${shared.bookedDate} ${shared.bookedTime}` };
      }
      const next = page.getByRole("button", { name: "Next 7 days" });
      if (await next.isDisabled()) break;
      await next.click();
    }
    throw new Error(`date ${shared.bookedDate} not found in the slot strip`);
  });

  s.step("the first student's feedback URL gives an error page", async ({ page }) => {
    if (!shared.feedbackPath) {
      log("  no feedback URL captured in scenario a: skipping");
      return { note: "no feedback URL captured; skipped" };
    }
    await page.goto(shared.feedbackPath);
    await see(page.getByText(/404|could.t be found|not found/i), "an error / not-found page");
    assert((await page.getByRole("heading", { name: "Mentor feedback" }).count()) === 0, "student2 can see the first student's feedback");
  }, { expect: reNotFound });
});

// =====================================================================================
// (c) mentor1: workspace, end the starting-soon session, publish feedback
// =====================================================================================
scenario("c", "Mentor: see the booking, end the starting-soon session, publish feedback", (s) => {
  s.step("log in as mentor1", async ({ page }) => {
    await login(page, ACCOUNTS.mentor1);
  }, { critical: true });

  s.step("workspace Upcoming shows the student's booking", async ({ page }) => {
    await page.goto("/mentorship/workspace");
    await see(heading(page, "Mentor workspace"), "Mentor workspace heading");
    await noErrorPanel(page);
    await see(page.getByRole("tab", { name: "Upcoming" }), "Upcoming tab");
    await see(page.getByRole("listitem").filter({ hasText: /E2E goal|Review my Polity/ }), "a booking from a student");
  }, { critical: true });

  s.step("end the starting-soon session (needs DEMO_MODE=true)", async ({ page }) => {
    await page.goto("/mentorship/workspace");
    const card = cardWithGoal(page, SOON_GOAL);
    if ((await card.count()) === 0) {
      log("  starting-soon session is not upcoming (already ended earlier): skipping");
      return { note: "starting-soon session already consumed; skipped" };
    }
    await card.getByRole("link", { name: "Join session" }).click();
    await page.waitForURL(/\/mentorship\/room\//);
    await see(heading(page, "Session room"), "Session room heading");
    const end = page.getByRole("button", { name: "End session", exact: true });
    if ((await end.count()) === 0) throw new Error(`no "End session" button (room_not_open or canEnd=false). ${DEMO_HINT}`);
    await end.click();
    const dlg = page.getByRole("dialog", { name: "End this session?" });
    await see(dlg, "End this session dialog");
    const ended = respondsTo(page, "POST", /\/bookings\/[^/]+\/end$/);
    await dlg.getByRole("button", { name: "End session now", exact: true }).click();
    const r = await ended;
    if (r.status() === 409) throw new Error(`POST /bookings/:id/end returned 409 room_not_open. ${DEMO_HINT}`);
    assert(r.ok(), `end session answered ${r.status()}`);
    await page.waitForURL(/\/mentorship\/workspace\?view=log/);
    shared.soonEnded = true;
  }, { expect: [{ status: 409, url: /\/bookings\/[^/]+\/(end|room)$/ }] });

  s.step("publish feedback with two suggested tasks", async ({ page }) => {
    await page.goto("/mentorship/workspace?view=log");
    await see(page.getByRole("tab", { name: "Session log" }), "Session log tab");
    const card = cardWithGoal(page, SOON_GOAL);
    if ((await card.getByRole("button", { name: "Write feedback" }).count()) === 0) {
      log("  no session awaiting feedback (already published earlier): skipping");
      return { note: "feedback already published earlier; skipped" };
    }
    await card.getByRole("button", { name: "Write feedback" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Write feedback" });
    await see(dlg, "Write feedback dialog");
    await dlg.getByLabel("What went well").fill(`E2E ${STAMP}: clear structure and good examples.`);
    await dlg.getByLabel("What to improve").fill("Tighten the introduction and add one current example.");
    await dlg.getByLabel("Next action").fill("Rewrite two answers with the structure we discussed.");
    for (let i = 1; i <= 2; i++) {
      await dlg.getByRole("button", { name: "Add suggested task", exact: true }).click();
      await dlg.getByLabel(`Task title ${i}`, { exact: true }).fill(`E2E task ${i} ${STAMP}`);
    }
    const sent = respondsTo(page, "POST", /\/mentor\/bookings\/[^/]+\/feedback$/);
    await dlg.getByRole("button", { name: "Publish feedback", exact: true }).click();
    assert((await sent).status() === 201, "publish feedback did not return 201");
    await gone(dlg, "Write feedback dialog");
    await see(page.getByRole("button", { name: "View feedback" }).first(), "View feedback button after publishing");
  });
});

// =====================================================================================
// (d) applicant: application received
// =====================================================================================
scenario("d", "Applicant: application received", (s) => {
  s.step("log in as applicant", async ({ page }) => {
    await login(page, ACCOUNTS.applicant);
  }, { critical: true });

  s.step("Become a mentor tab shows 'Application received'", async ({ page }) => {
    await page.goto("/mentorship");
    await see(heading(page, "Mentorship"), "Mentorship heading");
    if ((await page.getByRole("link", { name: "Mentor workspace" }).count()) > 0) {
      shared.applicantAlreadyMentor = true;
      log("  applicant is already a mentor (approved in an earlier run, no re-seed since): skipping");
      return { note: "applicant already approved; skipped" };
    }
    await page.goto("/mentorship?tab=apply");
    await see(page.getByRole("heading", { name: "Application received" }), "Application received");
  });
});

// =====================================================================================
// (e) admin: approve the application
// =====================================================================================
scenario("e", "Admin: approve the mentor application", (s) => {
  s.step("log in as admin", async ({ page }) => {
    await login(page, ACCOUNTS.admin);
  }, { critical: true });

  s.step("approve the applicant at /admin/mentors", async ({ page }) => {
    if (shared.applicantAlreadyMentor) {
      log("  applicant already approved: skipping");
      return { note: "applicant already approved; skipped" };
    }
    await page.goto("/admin/mentors");
    await see(heading(page, "Mentors"), "Mentors admin heading");
    await noErrorPanel(page);
    const row = page.getByRole("button", { name: new RegExp(APPLICANT) });
    await see(row, `${APPLICANT} application row`);
    await row.click();
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await see(approve, "Approve button");
    const done = respondsTo(page, "POST", /\/admin\/mentors\/applications\/[^/]+\/approve$/);
    await approve.click();
    assert((await done).ok(), "approve request failed");
    await see(page.getByRole("status").filter({ hasText: `${APPLICANT} approved.` }), "approval announced");
    assert((await page.getByRole("button", { name: new RegExp(APPLICANT) }).count()) === 0, "approved row should leave the submitted list");
    shared.approved = true;
  });
});

// =====================================================================================
// (f) applicant again: workspace link appears
// =====================================================================================
scenario("f", "Applicant: mentor workspace now available", (s) => {
  s.step("log in as applicant", async ({ page }) => {
    await login(page, ACCOUNTS.applicant);
  }, { critical: true });

  s.step("Mentor workspace link appears and the workspace opens", async ({ page }) => {
    await page.goto("/mentorship");
    await see(page.getByRole("link", { name: "Mentor workspace" }), "Mentor workspace link (mentor role granted)");
    await page.getByRole("link", { name: "Mentor workspace" }).click();
    await see(heading(page, "Mentor workspace"), "Mentor workspace heading");
    await noErrorPanel(page);
  });
});

// =====================================================================================
// runner
// =====================================================================================
function loadPlaywright() {
  const dir = process.env.PLAYWRIGHT_DIR;
  if (dir) return createRequire(path.join(path.resolve(dir), "noop.js"))("playwright");
  return createRequire(import.meta.url)("playwright"); // works when `playwright` is resolvable (e.g. NODE_PATH or a local install)
}

async function warmUp() {
  if (flag("skip-warmup")) return;
  log(`Warming up ${BASE} (free-tier API may be asleep; waiting up to 120 s)...`);
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    try {
      const r = await fetch(`${BASE}/api/v1/health`, { signal: AbortSignal.timeout(20000) });
      if (r.ok) return;
    } catch {
      /* keep trying */
    }
    await sleep(3000);
  }
  log("  health did not answer 200 within 120 s; continuing anyway");
}

function printPlan(list) {
  for (const sc of list) {
    console.log(`(${sc.id}) ${sc.title}`);
    for (const st of sc.steps) console.log(`    - ${st.name}${st.critical ? "  [critical: failure skips the rest of the scenario]" : ""}`);
  }
}

async function main() {
  const list = SCENARIOS.filter((sc) => !ONLY.length || ONLY.includes(sc.id));
  if (DRY) {
    console.log(`DRY RUN (nothing is executed). base-url=${BASE || "<required for a real run>"} out=${OUT} stamp=${STAMP}`);
    printPlan(list);
    return 0;
  }
  const problems = [];
  if (!BASE) problems.push("--base-url is required");
  if (!/^https?:\/\//.test(BASE)) problems.push("--base-url must start with http:// or https://");
  if (!PASSWORD) problems.push("DEMO_PASSWORD must be set in the environment");
  if (problems.length) {
    console.error(`usage: DEMO_PASSWORD=... [PLAYWRIGHT_DIR=...] node scripts/e2e/phase6.mjs --base-url <url> --out <dir>\n${problems.join("\n")}`);
    return 2;
  }
  let pw;
  try {
    pw = loadPlaywright();
  } catch (e) {
    console.error(`Cannot load Playwright (${e.message}). Set PLAYWRIGHT_DIR to a directory whose node_modules contains it; see scripts/e2e/README.md.`);
    return 2;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const origin = new URL(BASE).origin;
  await warmUp();
  const browser = await pw.chromium.launch({ headless: !HEADED });
  const summary = { baseUrl: BASE, stamp: STAMP, startedAt: new Date().toISOString(), finishedAt: null, passed: 0, failed: 0, skipped: 0, steps: [] };

  for (const sc of list) {
    log(`\n== (${sc.id}) ${sc.title}`);
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(60000);
    const page = await context.newPage();
    let issues = [];
    let expectList = [];
    const allowed = (status, url) => expectList.some((e) => e.status === status && (!e.url || e.url.test(url)));
    page.on("pageerror", (e) => issues.push(`uncaught page error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const loc = m.location()?.url ?? "";
      // "Failed to load resource" lines for the app's own origin are judged by the response listener (so the expect list applies).
      if (/Failed to load resource/.test(m.text())) {
        if (loc.startsWith(origin) || !loc) return;
        return; // other origins (e.g. Supabase) are not the app's responses
      }
      issues.push(`console.error: ${m.text().slice(0, 300)}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400 && r.url().startsWith(origin) && !allowed(r.status(), r.url())) {
        issues.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
      }
    });

    let abort = false;
    for (const st of sc.steps) {
      const rec = { scenario: sc.id, name: st.name, status: "PASS", ms: 0 };
      if (abort) {
        rec.status = "SKIP";
        summary.skipped++;
        summary.steps.push(rec);
        log(`SKIP  (${sc.id}) ${st.name}`);
        continue;
      }
      issues = [];
      expectList = st.expect ?? [];
      const t0 = Date.now();
      try {
        const detail = await st.run({ page });
        await sleep(300); // let trailing responses/console lines land before judging the step
        if (issues.length) throw new Error(`unexpected browser/network problems:\n  - ${[...new Set(issues)].join("\n  - ")}`);
        if (detail) rec.detail = detail;
      } catch (e) {
        rec.status = "FAIL";
        rec.error = redact(e.message).split("\n").slice(0, 8).join("\n");
        const shot = path.join(OUT, `${sc.id}-${st.name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}-FAIL.png`);
        try {
          await page.screenshot({ path: shot, fullPage: true });
          rec.screenshot = shot;
        } catch {
          /* page may be closed */
        }
        if (st.critical) abort = true;
      }
      rec.ms = Date.now() - t0;
      if (rec.status === "PASS") {
        summary.passed++;
        try {
          await page.screenshot({ path: path.join(OUT, `${sc.id}-${st.name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}-pass.png`) });
        } catch {
          /* ignore */
        }
      } else summary.failed++;
      summary.steps.push(rec);
      log(`${rec.status.padEnd(5)} (${sc.id}) ${st.name} [${rec.ms} ms]${rec.error ? `\n        ${rec.error.replace(/\n/g, "\n        ")}` : ""}`);
    }
    await context.close();
  }
  await browser.close();
  summary.finishedAt = new Date().toISOString();
  const json = redact(JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(OUT, "summary.json"), json);
  console.log(json);
  log(`\n${summary.failed === 0 ? "E2E OK" : "E2E FAILED"}: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped. Screenshots and summary.json in ${OUT}`);
  return summary.failed === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(redact(`E2E crashed: ${e?.stack ?? e}`));
    process.exit(1);
  },
);
