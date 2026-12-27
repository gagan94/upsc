#!/usr/bin/env node
// Notes v2 (sections, saved lesson passages, word search) click-through (Playwright, Node ESM). Run by hand against a deployed site:
//   DEMO_PASSWORD=... PLAYWRIGHT_DIR=/path/to/dir/with/node_modules node scripts/e2e/notes-v2.mjs \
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
// (a) student: sections, seeded saved passages, word search with where-from, filters
// =====================================================================================
scenario("a", "Student: sections, saved passages and word search", (s) => {
  const title = `E2E sections ${STAMP}`;
  const word = `quokka${STAMP}`;
  let noteUrl = "";

  s.step("notes home lists every note with section and saved-passage counts, and no type labels", async ({ page }) => {
    await login(page, ACCOUNTS.student);
    await page.goto("/notes");
    await see(heading(page, "Notes"), "Notes heading");
    await noErrorPanel(page);
    const row = page.getByRole("listitem").filter({ hasText: "Federalism — my notes" }).first();
    await see(row.getByText("2 sections"), "section count on the Federalism note");
    await see(row.getByText("3 saved passages"), "saved-passage count on the Federalism note");
    const text = (await page.locator("main").innerText()).toLowerCase();
    assert(!/handwritten|source-linked|download|export/.test(text), "no note types, download or export on the notes home");
  }, { critical: true });

  s.step("open the Federalism note: its saved passage shows where it came from", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("link", { name: "Federalism — my notes" }).first().click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    await see(page.getByRole("navigation", { name: "Sections" }), "sections outline");
    await see(page.getByText(/Dr B\. R\. Ambedkar chaired the Drafting Committee/), "saved passage text");
    await see(page.getByText(/Indian Polity › .* · .*Making of the Constitution/).first(), "subject › topic · lesson · lesson section");
  });

  s.step("create a note, add a second section, type in each, and see both autosave", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("button", { name: "New note" }).first().click();
    const dlg = page.getByRole("dialog", { name: "New note" });
    await dlg.getByLabel("Title").fill(title);
    await dlg.getByRole("button", { name: "Create note" }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    noteUrl = page.url();
    await page.getByRole("button", { name: "Add section" }).click();
    await see(page.getByLabel("Section 2 title"), "section 2");
    await page.getByLabel("Section 2 title").fill("Ideas");
    const bodies = page.getByRole("textbox", { name: /Note body|Section/ });
    const saved1 = respondsTo(page, "PATCH", /\/notes\/[^/]+\/sections\//);
    await bodies.nth(0).click();
    await page.keyboard.type(`First section ${word}`);
    assert((await saved1).ok(), "section 1 autosave failed");
    const saved2 = respondsTo(page, "PATCH", /\/notes\/[^/]+\/sections\//);
    await bodies.nth(1).click();
    await page.keyboard.type("Second section text");
    assert((await saved2).ok(), "section 2 autosave failed");
  });

  s.step("reload: both sections persisted", async ({ page }) => {
    await page.goto(noteUrl);
    await see(page.getByText(word), "section 1 text after reload");
    await see(page.getByText("Second section text"), "section 2 text after reload");
  });

  s.step("word search: a single word shows where it comes from, and the hit opens the right section", async ({ page }) => {
    await page.goto("/search?q=ambedkar&type=notes");
    await see(page.getByRole("list", { name: "Search results" }), "results");
    await see(page.getByText(/Indian Polity/).first(), "subject in the breadcrumb");
    await see(page.getByText(/Federalism — my notes ›/).first(), "note › section in the breadcrumb");
    await page.getByRole("link", { name: /^Open match in Federalism/ }).first().click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}\?.*section=/);
    await see(page.getByText(/Ambedkar/).first(), "the matching passage is on the page");
  });

  s.step("word search: the subject chips narrow the results", async ({ page }) => {
    await page.goto("/search?q=federalism");
    const group = page.getByRole("group", { name: "Filter by subject" });
    await see(group, "subject chips");
    const chips = group.getByRole("button");
    assert((await chips.count()) >= 2, "expected 'All subjects' plus at least one subject chip");
    const filtered = respondsTo(page, "GET", /\/search\?.*subject=/);
    await chips.nth(1).click();
    assert((await filtered).ok(), "subject-filtered search failed");
    await until(async () => /subject=/.test(page.url()), "URL to carry subject=");
  });

  s.step("filters: only notes with saved passages", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("button", { name: "Filters" }).click();
    const dlg = page.getByRole("dialog", { name: "Filter notes" });
    await dlg.getByLabel(/saved passages from lessons/).check();
    await dlg.getByRole("button", { name: "Apply filters" }).click();
    await page.waitForURL(/hasSources=true/);
    await see(page.getByRole("link", { name: "Federalism — my notes" }).first(), "Federalism note in the filtered list");
    const n = await page.getByRole("list", { name: "Your notes" }).getByRole("listitem").count();
    assert(n >= 1 && n <= 5, `only notes with saved passages should remain (saw ${n})`);
  });

  s.step("a notebook page lists its notes", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("navigation", { name: "Notebooks" }).getByRole("link", { name: /Indian Polity/ }).click();
    await page.waitForURL(/\/notes\/notebooks\//);
    await see(heading(page, "Indian Polity"), "notebook title");
    await see(page.getByRole("link", { name: "Federalism — my notes" }).first(), "its note");
  });

  s.step("read a lesson and save a paragraph to a new note, then open it from the note", async ({ page }) => {
    await page.goto("/learn");
    await page.getByRole("link", { name: "Indian Polity" }).first().click();
    await page.waitForURL(/\/learn\/indian-polity/);
    await page.getByRole("link", { name: /Making of the Constitution/ }).first().click();
    await page.waitForURL(/\/learn\/lessons\//);
    await see(heading(page, "Making of the Constitution"), "lesson title");
    await page.getByRole("button", { name: /^Save paragraph \d+ to notes$/ }).nth(1).click();
    const dlg = page.getByRole("dialog", { name: "Save to notes" });
    await see(dlg.getByLabel("New note title"), "new note title field");
    await dlg.getByLabel("New note title").fill(`E2E from lesson ${STAMP}`);
    const saved = respondsTo(page, "POST", /\/notes\/from-source$/);
    await until(async () => (await dlg.getByRole("button", { name: "Save to notes" }).isEnabled()), "Save enabled");
    await dlg.getByRole("button", { name: "Save to notes" }).click();
    assert((await saved).ok(), "from-source save failed");
    await dlg.getByRole("link", { name: "Open note" }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}/);
    await see(page.getByText(/Indian Polity ›/).first(), "where the passage came from");
    await see(page.getByRole("link", { name: "Open in lesson" }), "link back to the lesson");
  });

  s.step("delete the new note, and restore it from Trash", async ({ page }) => {
    await page.goto(noteUrl);
    const del = respondsTo(page, "DELETE", /\/notes\/[^/]+$/);
    await page.getByRole("button", { name: "Delete note" }).click();
    assert((await del).ok(), "delete failed");
    await page.goto("/notes/trash");
    const res = respondsTo(page, "POST", /\/restore$/);
    await page.getByRole("button", { name: `Restore ${title}` }).click();
    assert((await res).ok(), "restore failed");
  });
});

// =====================================================================================
// (b) student2: isolation
// =====================================================================================
scenario("b", "Another student cannot see the first student's notes or passages", (s) => {
  s.step("student2 finds no notes by that word", async ({ page }) => {
    await login(page, ACCOUNTS.student2);
    await page.goto("/search?q=ambedkar&type=notes");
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
    console.error(`usage: DEMO_PASSWORD=... [PLAYWRIGHT_DIR=...] node scripts/e2e/notes-v2.mjs --base-url <url> --out <dir>\n${problems.join("\n")}`);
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
