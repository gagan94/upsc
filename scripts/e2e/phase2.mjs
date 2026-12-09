#!/usr/bin/env node
// Phase 2 (Notes & Search) click-through (Playwright, Node ESM). Run by hand against a deployed site:
//   DEMO_PASSWORD=... PLAYWRIGHT_DIR=/path/to/dir/with/node_modules node scripts/e2e/phase2.mjs \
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
// (a) student: notes CRUD, autosave, trash, search
// =====================================================================================
scenario("a", "Student: notes, autosave, trash and search", (s) => {
  const title = `E2E note ${STAMP}`;
  const word = `zebra${STAMP}`;
  let noteUrl = "";

  s.step("log in and see the sample notes in their notebooks", async ({ page }) => {
    await login(page, ACCOUNTS.student);
    await page.goto("/notes");
    await see(heading(page, "Notes"), "Notes heading");
    await noErrorPanel(page);
    await see(page.getByRole("navigation", { name: "Notebooks" }), "notebook list");
    await see(page.getByRole("link", { name: "Federalism — my notes" }), "seeded Federalism note");
    const n = await page.getByRole("list", { name: "Your notes" }).getByRole("listitem").count();
    assert(n >= 6, `expected >= 6 sample notes, saw ${n}`);
    return { notes: n };
  }, { critical: true });

  s.step("create a note, type, and see it autosave", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("button", { name: "New note" }).first().click();
    const dlg = page.getByRole("dialog", { name: "New note" });
    await dlg.getByLabel("Title").fill(title);
    await dlg.getByRole("button", { name: "Create note" }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    noteUrl = page.url();
    const body = page.getByRole("textbox", { name: "Note body" });
    await see(body, "editor body");
    await body.click();
    const saved = respondsTo(page, "PATCH", /\/notes\//);
    await page.keyboard.type(`Federal ${word} paragraph`);
    assert((await saved).ok(), "autosave PATCH failed");
    await see(page.getByRole("status").filter({ hasText: "Saved" }), "Saved status");
  });

  s.step("reload: the text persisted; edit tags and move notebook", async ({ page }) => {
    await page.goto(noteUrl);
    await see(page.getByText(word), "typed text after reload");
    const tag = page.getByLabel("Tags");
    await tag.fill("e2e");
    await tag.press("Enter");
    await page.getByLabel("Notebook").selectOption({ label: "Economy" }).catch(async () => {
      const opts = await page.getByLabel("Notebook").locator("option").allInnerTexts();
      await page.getByLabel("Notebook").selectOption({ label: opts.find((o) => o !== "Unfiled") ?? opts[0] });
    });
    const saved = respondsTo(page, "PATCH", /\/notes\//);
    assert((await saved).ok(), "autosave of tags/notebook failed");
    await see(page.getByRole("status").filter({ hasText: "Saved" }), "Saved status after edit");
  });

  s.step("delete the note, find it in Trash and restore it", async ({ page }) => {
    await page.goto(noteUrl);
    await see(page.getByRole("button", { name: "Delete note" }), "Delete note button");
    const del = respondsTo(page, "DELETE", /\/notes\//);
    await page.getByRole("button", { name: "Delete note" }).click();
    assert((await del).ok(), "delete failed");
    await page.waitForURL(/\/notes$/);
    await page.goto("/notes/trash");
    await see(page.getByText(title), "note in Trash");
    const res = respondsTo(page, "POST", /\/restore$/);
    await page.getByRole("button", { name: `Restore ${title}` }).click();
    assert((await res).ok(), "restore failed");
    await gone(page.getByText(title), "note leaves Trash");
    await page.goto("/notes");
    await see(page.getByRole("link", { name: title }), "restored note in the list");
  });

  s.step("⌘K search finds the Federalism note", async ({ page }) => {
    await page.goto("/home");
    await page.keyboard.press("Control+K");
    const dlg = page.getByRole("dialog", { name: "Search" });
    await see(dlg, "search palette");
    await dlg.getByRole("combobox").fill("federalism");
    await see(dlg.getByRole("option").first(), "a result option");
    await dlg.getByRole("combobox").press("Enter");
    await page.waitForURL(/\/(notes|learn|practice)/);
  });

  s.step("search page: tabs, counts, no answers shown for questions", async ({ page }) => {
    await page.goto("/search?q=federalism");
    await see(page.getByRole("tab", { name: /^All/ }), "All tab");
    await see(page.getByRole("list", { name: "Search results" }), "results");
    await page.getByRole("tab", { name: /^Questions/ }).click();
    await until(async () => /type=questions/.test(page.url()), "URL to carry type=questions");
    const text = (await page.locator("main").innerText()).toLowerCase();
    assert(!/correct answer|explanation/.test(text), "question results must not reveal answers");
    await page.goto("/search?q=federalism&type=notes");
    await see(page.getByRole("link", { name: /^Open / }), "a note result");
  });

  s.step("search nonsense: empty state with Ask AI", async ({ page }) => {
    await page.goto("/search?q=qzxvwkjh");
    await see(page.getByText(/No results for/), "empty state");
    await page.getByRole("button", { name: /Ask AI about/ }).click();
    await see(page.getByRole("dialog", { name: "Ask AI" }), "Ask AI panel");
    await see(page.getByText("qzxvwkjh"), "pre-filled question");
  });

  s.step("conflict: save in two tabs, the second shows the banner", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("link", { name: title }).first().click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    const url = page.url();
    const other = await page.context().newPage();
    await other.goto(url);
    await see(other.getByLabel("Title"), "title field in second tab");
    await see(page.getByLabel("Title"), "title field in first tab");
    const saved1 = respondsTo(page, "PATCH", /\/notes\//);
    await page.getByLabel("Title").fill(`${title} A`);
    await page.getByLabel("Title").blur();
    assert((await saved1).ok(), "first tab save failed");
    await other.getByLabel("Title").fill(`${title} B`);
    await other.getByLabel("Title").blur();
    await see(other.getByText(/This note changed elsewhere/), "conflict banner");
    await other.close();
  }, { expect: [{ status: 409, url: /\/notes\// }] });
});

// =====================================================================================
// (b) student2: isolation
// =====================================================================================
scenario("b", "Another student cannot see the first student's notes", (s) => {
  s.step("student2 does not see notes in search", async ({ page }) => {
    await login(page, ACCOUNTS.student2);
    await page.goto("/search?q=federalism&type=notes");
    await see(page.getByText(/No results for|Type at least/), "no notes for student2");
  }, { critical: true });

  s.step("student2 cannot open student1's note id", async ({ page }) => {
    await page.goto("/notes/00000000-0000-4000-8000-000000000001");
    await see(page.getByText(/could not be found|not found|404/i), "not-found page");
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
    console.error(`usage: DEMO_PASSWORD=... [PLAYWRIGHT_DIR=...] node scripts/e2e/phase2.mjs --base-url <url> --out <dir>\n${problems.join("\n")}`);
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
