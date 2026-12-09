#!/usr/bin/env node
// Mock news producer: pushes HMAC-signed sample articles to the ingestion API (contract v1).
//   INGEST_SECRET=... node scripts/mock-news-producer.mjs --api-url https://<api> --count 3 [--source the_hindu]
//     [--duplicate] [--bad-signature] [--retract <article-id>] [--dry-run]
// The secret is read from the environment only and never printed. `--retract` takes the article id the API
// returned on creation (printed as `created id=…`). Articles are original sample text, ids are `mock-<date>-<n>`.
import { createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";

/** Same contract as apps/api/src/affairs/ingest-auth.ts `signIngest`: sha256=HMAC(secret, "<ts>.<rawbody>"). */
export function signIngest(secret, timestamp, rawBody) {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex")}`;
}

const TEMPLATES = [
  {
    title: "Why the Seventh Schedule matters for Centre–State relations",
    summary: "The Seventh Schedule divides subjects between the Union, the States and a Concurrent list, and shapes who can legislate on what.",
    text: "The Seventh Schedule contains three lists: the Union List, the State List and the Concurrent List. Parliament has exclusive power over the first, State legislatures over the second, and both may legislate on the third, with Union law prevailing in a conflict.\n\n## Why it matters\n\n- It sets the boundary of legislative power.\n- Residuary powers rest with Parliament under Article 248.\n- Disputes are settled by courts through the doctrine of pith and substance.",
    hints: { syllabusSlugs: ["prelims-polity", "mains-gs-2"], examUse: ["prelims", "mains"], prelimsPoints: ["Residuary powers vest in Parliament (Article 248)."], mainsAngles: ["Discuss how the Concurrent List has evolved the balance of federalism."] },
  },
  {
    title: "Coastal wetlands and the case for Ramsar site management plans",
    summary: "Wetlands filter water, buffer storms and store carbon; management plans decide whether designation turns into protection.",
    text: "Coastal wetlands such as mangroves and salt marshes absorb storm surges, filter run-off and store large amounts of carbon.\n\n## What designation does\n\n- Listing under the Ramsar Convention signals international commitment.\n- It does not by itself restrict land use; national law and site management plans do.\n- Monitoring of water quality and bird counts shows whether a plan works.",
    hints: { syllabusSlugs: ["prelims-environment", "mains-gs-3"], examUse: ["prelims", "mains"], prelimsPoints: ["Ramsar listing is a voluntary international commitment."], mainsAngles: ["Evaluate wetland conservation policy in India."] },
  },
  {
    title: "How the repo rate transmits to loan and deposit rates",
    summary: "A change in the policy repo rate feeds through to lending and deposit rates with a lag that depends on how loans are priced.",
    text: "The repo rate is the rate at which the central bank lends to banks. When it changes, banks reprice loans linked to an external benchmark first, and deposits and older loans later.\n\n## Transmission\n\n- External-benchmark loans reset within a quarter.\n- Fixed-rate loans and deposits adjust slowly.\n- Liquidity conditions can strengthen or weaken the effect.",
    hints: { syllabusSlugs: ["prelims-economy", "mains-gs-3"], examUse: ["prelims", "mains"], prelimsPoints: ["Repo rate: the rate at which the RBI lends to banks against securities."], mainsAngles: ["Examine the challenges of monetary policy transmission."] },
  },
];

export function buildArticle({ source, index, date, now = new Date() }) {
  const t = TEMPLATES[index % TEMPLATES.length];
  return {
    source,
    sourceArticleId: `mock-${date}-${index + 1}`,
    url: `https://example.com/mock/${date}/${index + 1}`,
    title: t.title,
    publishedAt: now.toISOString(),
    language: "en",
    redistributionAllowed: true,
    body: { text: t.text },
    summary: t.summary,
    tags: ["mock"],
    hints: t.hints,
  };
}

async function post(apiUrl, secret, route, body, { badSignature = false, method = "POST" } = {}) {
  const raw = JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000);
  const sig = badSignature ? signIngest("not-the-secret", ts, raw) : signIngest(secret, ts, raw);
  const res = await fetch(`${apiUrl}/api/v1/ingest/v1${route}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Ingest-Timestamp": String(ts), "X-Ingest-Signature": sig },
    body: raw,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, json };
}

function describe(r) {
  if (r.status === 201) return `created id=${r.json?.id} status=${r.json?.status}`;
  if (r.status === 200 && r.json?.duplicate) return `duplicate id=${r.json.id}`;
  if (r.status === 200) return `ok ${JSON.stringify(r.json)}`;
  return `rejected ${r.status} ${r.json?.error?.code ?? ""}`.trim();
}

export async function main(argv, env = process.env, out = console.log) {
  const flag = (n) => argv.includes(`--${n}`);
  const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d;
  };
  const apiUrl = (opt("api-url", "") || "").replace(/\/+$/, "");
  const count = Number(opt("count", "3"));
  const source = opt("source", "the_hindu");
  const dry = flag("dry-run");
  const secret = env.INGEST_SECRET ?? "";
  if (!dry && (!apiUrl || !secret)) {
    out("Usage: INGEST_SECRET=... node scripts/mock-news-producer.mjs --api-url <url> [--count N] [--source s] [--duplicate] [--bad-signature] [--retract <id>] [--dry-run]");
    return 2;
  }
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "") + String(Date.now()).slice(-5);
  const articles = Array.from({ length: Number.isFinite(count) && count > 0 ? count : 0 }, (_, i) => buildArticle({ source, index: i, date }));
  const retractId = opt("retract", "");
  let failed = false;
  if (dry) {
    for (const a of articles) out(JSON.stringify(a, null, 2));
    return 0;
  }
  if (retractId) {
    const r = await post(apiUrl, secret, `/articles/${encodeURIComponent(retractId)}/retract`, { reason: "Withdrawn by the mock producer" });
    out(`retract ${retractId}: ${describe(r)}`);
    return r.status === 200 ? 0 : 1;
  }
  if (flag("bad-signature")) {
    const r = await post(apiUrl, secret, "/articles", articles[0] ?? buildArticle({ source, index: 0, date }), { badSignature: true });
    out(`bad-signature: ${describe(r)}`);
    return r.status === 401 ? 0 : 1;
  }
  for (const a of articles) {
    const r = await post(apiUrl, secret, "/articles", a);
    out(`${a.sourceArticleId}: ${describe(r)}`);
    if (r.status !== 201) failed = true;
  }
  if (flag("duplicate") && articles[0]) {
    const r = await post(apiUrl, secret, "/articles", articles[0]);
    out(`duplicate of ${articles[0].sourceArticleId}: ${describe(r)}`);
    if (!(r.status === 200 && r.json?.duplicate)) failed = true;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(`producer failed: ${e.message}`);
    process.exit(1);
  });
}
