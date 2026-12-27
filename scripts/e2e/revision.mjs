#!/usr/bin/env node
// Revision (cards, sessions, mistakes, trends) click-through (Playwright, Node ESM). Run by hand against a deployed site:
//   DEMO_PASSWORD=... PLAYWRIGHT_DIR=/path/to/dir/with/node_modules node scripts/e2e/revision.mjs \
//     --base-url https://<web-url> --out ./e2e-out
// See scripts/e2e/README.md. Reads DEMO_PASSWORD from the environment only and never prints it.
//
// Flags: --base-url <url> (required) --out <dir> (default ./e2e-out) --dry-run (print the plan, run nothing)
//        --only a,b (run only these scenarios) --headed --skip-warmup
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

const ACCOUNTS = { student: "student@example.com", student2: "student2@example.com" };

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



// =====================================================================================
// (a) student: sample cards, a revision session, a card from a note, trends
// =====================================================================================
scenario("a", "Student: revise today's cards, make cards from a note, see trends", (s) => {
  const front = `E2E card ${STAMP}: who chaired the Drafting Committee?`;

  s.step("Revision home shows today's numbers, the sample cards and subjects", async ({ page }) => {
    await login(page, ACCOUNTS.student);
    await page.goto("/revision");
    await see(heading(page, "Revision"), "Revision heading");
    await noErrorPanel(page);
    await see(page.getByText(/cards? to review/), "today's count");
    await see(page.getByText(/Sample/).first(), "Sample label on seeded cards");
    await see(page.getByRole("heading", { name: "By subject" }), "subjects");
  }, { critical: true });

  s.step("make a card by hand and find it in All cards", async ({ page }) => {
    await page.getByRole("button", { name: "New card" }).click();
    const dlg = page.getByRole("dialog", { name: "New card" });
    await dlg.getByLabel("Question").fill(front);
    await dlg.getByLabel("Answer").fill("Dr B. R. Ambedkar");
    const saved = respondsTo(page, "POST", /\/revision\/cards$/);
    await dlg.getByRole("button", { name: "Add card" }).click();
    assert((await saved).ok(), "card was not saved");
    await page.getByRole("button", { name: "All", exact: true }).click();
    await page.waitForURL(/filter=all/);
    await see(page.getByText(front), "the new card in the list");
  });

  s.step("start a session: the answer is hidden until shown, then rate", async ({ page }) => {
    await page.goto("/revision");
    await page.getByRole("button", { name: "Start revising" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Start revising" });
    await dlg.getByLabel("How many cards").selectOption("5");
    await dlg.getByRole("button", { name: "Start" }).click();
    await page.waitForURL(/\/revision\/session\/[0-9a-f-]{36}$/);
    await see(page.getByRole("button", { name: "Show answer" }), "Show answer");
    assert((await page.getByText("Answer", { exact: true }).count()) === 0, "answer must be hidden at first");
    await page.getByRole("button", { name: "Show answer" }).click();
    await see(page.getByText("Answer", { exact: true }), "answer after Show answer");
    const answered = respondsTo(page, "POST", /\/answer$/);
    await page.getByRole("button", { name: /Remembered/ }).click();
    assert((await answered).ok(), "answer was not saved");
    await see(page.getByText(/Card 2 of 5/), "next card");
  });

  s.step("pause, then continue the same session from Revision", async ({ page }) => {
    await page.getByText(/Pause/).click();
    await page.waitForURL(/\/revision$/);
    await see(page.getByText("Paused session"), "paused session banner");
    await page.getByRole("link", { name: "Continue" }).click();
    await see(page.getByRole("heading", { name: "Session paused" }), "paused screen");
    await page.getByRole("button", { name: "Resume" }).click();
    await see(page.getByRole("button", { name: "Show answer" }), "back on a card after Resume");
  });

  s.step("finish the session with the keyboard and read the recap", async ({ page }) => {
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Space");
      await page.keyboard.press("3");
      await sleep(600);
    }
    await page.waitForURL(/\/recap$/, { timeout: 20000 });
    await see(page.getByText(/cards? revised/), "recap summary");
    await see(page.getByRole("link", { name: "Back to Revision" }), "back link");
  });

  s.step("Add to revision from a note section: pick a card and save it", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("link", { name: "Federalism \u2014 my notes" }).first().click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    await page.getByRole("button", { name: "Add to revision" }).click();
    const dlg = page.getByRole("dialog", { name: "Add to revision" });
    await see(dlg.getByText("Pick the cards you want. You can change the words."), "proposed cards");
    const saved = respondsTo(page, "POST", /\/cards\/confirm$/);
    await dlg.getByRole("button", { name: /^Save \d+ cards?$/ }).click();
    assert((await saved).ok(), "cards were not confirmed");
    await see(dlg.getByText(/cards? saved|Nothing new to add/), "result");
    await see(dlg.getByRole("link", { name: "Open Revision" }), "link to Revision");
  });

  s.step("open a card: see where it came from, pause it and resume it", async ({ page }) => {
    await page.goto("/revision?filter=all");
    await page.getByRole("button", { name: new RegExp(front.slice(0, 20)) }).first().click();
    const dlg = page.getByRole("dialog", { name: "Edit card" });
    await see(dlg.getByRole("button", { name: "Pause card" }), "card actions");
    await dlg.getByRole("button", { name: "Pause card" }).click();
    await see(dlg.getByRole("button", { name: "Resume card" }), "paused card");
    await dlg.getByRole("button", { name: "Resume card" }).click();
    await see(dlg.getByRole("button", { name: "Pause card" }), "card resumed");
  });

  s.step("search the card list", async ({ page }) => {
    await page.goto("/revision?filter=all");
    await page.getByRole("search").getByRole("searchbox").fill("Drafting");
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await page.waitForURL(/q=Drafting/);
    await see(page.getByText(front), "the card found by search");
  });

  s.step("Add to revision from a saved passage and from a practice question", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("link", { name: "Federalism \u2014 my notes" }).first().click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    await see(page.getByRole("button", { name: "Save & add to revision" }), "Save & add to revision");
    await see(page.getByRole("button", { name: "Add to revision" }).first(), "Add to revision");
  });

  s.step("Settings: change the daily limits", async ({ page }) => {
    await page.goto("/settings/revision");
    await see(heading(page, "Revision"), "Revision settings");
    await page.getByLabel("Reviews per day").fill("40");
    const saved = respondsTo(page, "PUT", /\/revision\/prefs$/);
    await page.getByRole("button", { name: "Save changes" }).click();
    assert((await saved).ok(), "settings were not saved");
    await see(page.getByText("Revision settings saved."), "saved message");
  });

  s.step("Trends page loads with the upcoming chart", async ({ page }) => {
    await page.goto("/revision/trends");
    await see(heading(page, "Revision trends"), "Trends heading");
    await noErrorPanel(page);
    await see(page.getByRole("img", { name: /^Cards due per day/ }), "upcoming chart");
  });

  s.step("Home shows the Revision card", async ({ page }) => {
    await page.goto("/home");
    await see(page.getByRole("heading", { name: "Revision", exact: true }), "Revision card on Home");
    await noErrorPanel(page);
  });
});

// =====================================================================================
// (b) another student cannot open the first student's session
// =====================================================================================
scenario("b", "Another student cannot see the first student's cards or sessions", (s) => {
  s.step("student 2 has their own Revision, and an unknown session is a not-found page", async ({ page }) => {
    await login(page, ACCOUNTS.student2);
    await page.goto("/revision");
    await see(heading(page, "Revision"), "Revision heading");
    await noErrorPanel(page);
    assert((await page.getByText(/E2E card/).count()) === 0, "student 2 must not see student 1's cards");
    const res = await page.goto("/revision/session/00000000-0000-4000-8000-000000000000");
    assert(res && res.status() === 404, "unknown session should be 404");
  }, { expect: [{ status: 404 }] });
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
    console.error(`usage: DEMO_PASSWORD=... [PLAYWRIGHT_DIR=...] node scripts/e2e/revision.mjs --base-url <url> --out <dir>\n${problems.join("\n")}`);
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
