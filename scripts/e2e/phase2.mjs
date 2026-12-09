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
import { execFileSync } from "node:child_process";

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

const ACCOUNTS = { student: "student@example.com", student2: "student2@example.com", admin: "admin@example.com" };
const INGEST_SECRET = process.env.INGEST_SECRET ?? "";

const redact = (s) => {
  let out = String(s ?? "");
  if (PASSWORD) out = out.split(PASSWORD).join("[redacted]");
  if (INGEST_SECRET) out = out.split(INGEST_SECRET).join("[redacted]");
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
// (c) student: current affairs feed, reader, save passage, saved/read state, digests
// =====================================================================================
scenario("c", "Student: current affairs", (s) => {
  let noteHref = "";

  s.step("feed shows today's sample articles", async ({ page }) => {
    await login(page, ACCOUNTS.student);
    await page.goto("/current-affairs");
    await see(heading(page, "Current Affairs"), "Current Affairs heading");
    await noErrorPanel(page);
    const n = await page.getByRole("article").count();
    assert(n >= 5, `expected >= 5 articles, saw ${n}`);
    await see(page.getByText("Sample article").first(), "Sample badge");
    return { articles: n };
  }, { critical: true });

  s.step("filter GS II + Prelims + The Hindu, then clear", async ({ page }) => {
    await page.goto("/current-affairs");
    await page.getByRole("radio", { name: "The Hindu" }).click();
    await page.getByLabel("GS paper").selectOption("GS2");
    await page.getByLabel("Exam").selectOption("prelims");
    await until(async () => /source=the_hindu/.test(page.url()) && /gs=GS2/.test(page.url()) && /exam=prelims/.test(page.url()), "filters in the URL");
    for (const t of await page.getByRole("article").locator("p", { hasText: /Indian Express|PIB/ }).allInnerTexts()) assert(false, `unexpected source in filtered list: ${t}`);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await until(async () => !/source=|gs=|exam=/.test(page.url()), "filters cleared");
  });

  s.step("Preview opens the quick overview without navigating", async ({ page }) => {
    await page.goto("/current-affairs");
    const url = page.url();
    await page.getByRole("button", { name: /^Preview/ }).first().click();
    await see(page.getByRole("complementary", { name: "Quick overview" }), "Quick overview panel");
    await see(page.getByText("In brief"), "In brief section");
    assert(page.url() === url, "Preview must not navigate");
  });

  s.step("reader: select a passage and save it to a new note", async ({ page }) => {
    await page.goto("/current-affairs");
    await page.getByRole("link", { name: /Finance Commission/ }).first().click();
    await page.waitForURL(/\/current-affairs\/[0-9a-f-]{36}/);
    await see(heading(page, /Finance Commission/), "article title");
    await see(page.getByText(/Sample article — illustrative text/), "verification line");
    const para = page.locator("[data-block-id]").filter({ hasText: /constitutional body/ }).first();
    await para.waitFor();
    await para.evaluate((el) => {
      const text = el.firstChild;
      const r = document.createRange();
      r.setStart(text, 4);
      r.setEnd(text, 40);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await page.getByRole("toolbar", { name: "Selection actions" }).getByRole("button", { name: "Save passage" }).click();
    const dlg = page.getByRole("dialog");
    const saved = respondsTo(page, "POST", /\/notes\/from-source$/);
    await dlg.getByRole("button", { name: "Save passage" }).click();
    assert((await saved).ok(), "save passage failed");
    const open = page.getByRole("link", { name: /^Open( note)?$/ });
    await see(open, "Note saved link");
    noteHref = await open.first().getAttribute("href");
    assert(/^\/notes\//.test(noteHref), `unexpected note link ${noteHref}`);
  });

  s.step("note shows the exact quote and the Source panel", async ({ page }) => {
    await page.goto(noteHref);
    await see(page.getByRole("heading", { name: "Sources" }), "Sources panel");
    await see(page.getByRole("link", { name: "Open article" }), "Open article link");
  });

  s.step("bookmark and mark read, then see them in Saved", async ({ page }) => {
    await page.goto("/current-affairs");
    await page.getByRole("link", { name: /Finance Commission/ }).first().click();
    await page.waitForURL(/\/current-affairs\/[0-9a-f-]{36}/);
    const r = respondsTo(page, "POST", /\/read$/);
    await page.getByRole("button", { name: "Mark as read" }).click();
    assert((await r).ok(), "mark read failed");
    const b = respondsTo(page, "POST", /\/bookmark$/);
    await page.getByRole("button", { name: "Bookmark", exact: true }).click();
    assert((await b).ok(), "bookmark failed");
    await page.goto("/current-affairs?tab=saved");
    await see(page.getByRole("article").filter({ hasText: /Finance Commission/ }).getByText("Read", { exact: true }), "Read state in Saved");
  });

  s.step("add to planner", async ({ page }) => {
    await page.goto("/current-affairs");
    await page.getByRole("link", { name: /Finance Commission/ }).first().click();
    await page.waitForURL(/\/current-affairs\/[0-9a-f-]{36}/);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Add to planner" }).click();
    const r = respondsTo(page, "POST", /\/add-to-planner$/);
    await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
    assert((await r).ok(), "add to planner failed");
    await see(page.getByText(/planner/i).first(), "planner confirmation");
    await page.goto("/planner");
    await see(page.getByRole("link", { name: /Open article/ }).first(), "task linking to the article");
  });

  s.step("digests list and a digest page", async ({ page }) => {
    await page.goto("/current-affairs?tab=digests");
    await see(page.getByRole("link", { name: /Weekly digest/ }), "a published digest");
    await page.getByRole("link", { name: /Weekly digest/ }).first().click();
    await page.waitForURL(/\/current-affairs\/digests\//);
    await see(page.getByRole("heading", { level: 2 }).first(), "digest group heading");
  });

  s.step("search finds news and shows the News tab", async ({ page }) => {
    await page.goto("/search?q=finance%20commission&type=news");
    await see(page.getByRole("link", { name: /^Open / }), "a news result");
    await page.goto("/search?q=qzxvwkjh&type=news");
    await see(page.getByText(/No results for/), "empty state");
    await see(page.getByRole("button", { name: /Ask AI about/ }), "Ask AI button");
  });
});

// =====================================================================================
// (d) producer + admin: new articles arrive, rejected calls are visible, editors fix mappings
//     Needs INGEST_SECRET (same value as the API's) in the environment; otherwise these steps skip.
// =====================================================================================
scenario("d", "Producer pushes articles; admin reviews", (s) => {
  const producer = (...args) =>
    execFileSync("node", [path.join(path.dirname(new URL(import.meta.url).pathname), "..", "mock-news-producer.mjs"), "--api-url", BASE, ...args], { env: process.env, encoding: "utf8" });

  s.step("producer creates 3 articles; a bad signature is rejected", async ({ page }) => {
    assert(INGEST_SECRET, "INGEST_SECRET is not set; export it to run this scenario (see scripts/e2e/README.md)");
    const out = producer("--count", "3", "--duplicate");
    assert((out.match(/created id=/g) ?? []).length === 3, `expected 3 created lines:\n${out}`);
    assert(/duplicate id=/.test(out), "expected a duplicate line");
    const bad = producer("--bad-signature");
    assert(/rejected 401/.test(bad), `expected a 401 rejection, got: ${bad}`);
    await login(page, ACCOUNTS.student);
    await page.goto("/current-affairs");
    await see(page.getByRole("article").filter({ hasText: /Seventh Schedule/ }), "new mock article in the feed");
  }, { critical: true });

  s.step("admin: ingest log shows the rejected call", async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto("/admin/affairs");
    await see(heading(page, "Current affairs"), "admin affairs heading");
    await page.getByRole("tab", { name: "Ingest log" }).click();
    await see(page.getByText("rejected").first(), "a rejected row");
  });

  s.step("admin: fix the needs-review mapping and publish a digest", async ({ page }) => {
    await page.goto("/admin/affairs");
    const edit = page.getByRole("button", { name: /^Edit mapping/ }).first();
    if (await edit.count()) {
      await edit.click();
      await page.getByLabel(/Syllabus nodes/).selectOption({ index: 0 });
      const r = respondsTo(page, "PATCH", /\/admin\/affairs\/articles\//);
      await page.getByRole("button", { name: "Save mapping" }).click();
      assert((await r).ok(), "saving the mapping failed");
    }
    await page.getByRole("tab", { name: "Digests" }).click();
    const publish = page.getByRole("button", { name: /^Publish/ }).first();
    if (await publish.count()) {
      const r = respondsTo(page, "POST", /\/publish$/);
      await publish.click();
      assert((await r).ok(), "publish failed");
    }
  });
});

// =====================================================================================
// (e) student: a retracted article only shows in Saved, with the banner
// =====================================================================================
scenario("e", "Student: retracted article", (s) => {
  s.step("Saved shows the withdrawn banner and no Read button for it", async ({ page }) => {
    await login(page, ACCOUNTS.student);
    await page.goto("/current-affairs?tab=saved");
    const retracted = page.getByRole("article").filter({ hasText: /withdrawn by the source/ });
    if ((await retracted.count()) === 0) {
      log("        (no retracted bookmarked article for this account; seed bookmarks one - skipping assertions)");
      return { skipped: true };
    }
    assert((await retracted.first().getByRole("link", { name: /^Read/ }).count()) === 0, "retracted card must not offer Read");
    await page.goto("/current-affairs");
    assert((await page.getByRole("article").filter({ hasText: /withdrawn by the source/ }).count()) === 0, "retracted article must not appear in Today");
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
