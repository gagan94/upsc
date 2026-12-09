// Run: node --test scripts/test/mock-news-producer.test.mjs
// Guards against drift between the producer's signing helper and the API's `signIngest` contract.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { buildArticle, main, signIngest } from "../mock-news-producer.mjs";

test("signature matches the documented contract (sha256=HMAC(secret, '<ts>.<rawbody>'))", () => {
  const expected = `sha256=${createHmac("sha256", "s3cret").update('1700000000.{"a":1}').digest("hex")}`;
  assert.equal(signIngest("s3cret", 1700000000, '{"a":1}'), expected);
});

test("a different body or timestamp changes the signature", () => {
  const base = signIngest("k", 1, "x");
  assert.notEqual(base, signIngest("k", 2, "x"));
  assert.notEqual(base, signIngest("k", 1, "y"));
  assert.notEqual(base, signIngest("other", 1, "x"));
});

test("built articles satisfy the ingest rules (https url, en, redistributable, unique ids)", () => {
  const a = buildArticle({ source: "pib", index: 0, date: "20261209" });
  const b = buildArticle({ source: "pib", index: 1, date: "20261209" });
  assert.ok(a.url.startsWith("https://"));
  assert.equal(a.language, "en");
  assert.equal(a.redistributionAllowed, true);
  assert.notEqual(a.sourceArticleId, b.sourceArticleId);
  assert.ok(new Date(a.publishedAt).getTime() > 0);
});

test("dry-run prints payloads without network or a secret", async () => {
  const lines = [];
  const code = await main(["--dry-run", "--count", "2"], {}, (l) => lines.push(l));
  assert.equal(code, 0);
  assert.equal(lines.length, 2);
  assert.ok(JSON.parse(lines[0]).title);
});

test("missing secret or url prints usage and never prints a secret", async () => {
  const lines = [];
  const code = await main(["--count", "1"], { INGEST_SECRET: "" }, (l) => lines.push(l));
  assert.equal(code, 2);
  assert.match(lines[0], /Usage/);
});
