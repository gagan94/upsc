// Neutral (no "use client"): feed query parsing and serialisation shared by the server page and client components.
import { isAffairsTab, type AffairsTab } from "./affairs-tabs";

export const FEED_SORTS = ["newest", "oldest"] as const;
export const GS_OPTIONS = ["GS1", "GS2", "GS3", "GS4"] as const;
export const EXAM_OPTIONS = ["prelims", "mains"] as const;
const SOURCES = ["the_hindu", "indian_express", "pib"];

export interface AffairsQuery {
  tab: AffairsTab;
  source?: string;
  gs?: string;
  subject?: string;
  exam?: string;
  read?: "read" | "unread";
  sort?: "newest" | "oldest";
  q?: string;
  date?: string;
  from?: string;
  to?: string;
  cursor?: string;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const isDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export function parseAffairsQuery(sp: Raw): AffairsQuery {
  const tab = one(sp.tab);
  const source = one(sp.source);
  const gs = one(sp.gs);
  const exam = one(sp.exam);
  const read = one(sp.read);
  const sort = one(sp.sort);
  const q = one(sp.q)?.trim();
  return {
    tab: isAffairsTab(tab) ? tab : "today",
    source: source && SOURCES.includes(source) ? source : undefined,
    gs: gs && (GS_OPTIONS as readonly string[]).includes(gs) ? gs : undefined,
    subject: one(sp.subject)?.replace(/[^A-Za-z0-9_-]/g, "") || undefined,
    exam: exam && (EXAM_OPTIONS as readonly string[]).includes(exam) ? exam : undefined,
    read: read === "read" || read === "unread" ? read : undefined,
    sort: sort === "oldest" ? "oldest" : undefined,
    q: q && q.length >= 2 ? q : undefined,
    date: isDate(one(sp.date)),
    from: isDate(one(sp.from)),
    to: isDate(one(sp.to)),
  };
}

function serialise(p: AffairsQuery, withTab: boolean): URLSearchParams {
  const sp = new URLSearchParams();
  if (withTab && p.tab !== "today") sp.set("tab", p.tab);
  if (p.source) sp.set("source", p.source);
  if (p.gs) sp.set("gs", p.gs);
  if (p.subject) sp.set("subject", p.subject);
  if (p.exam) sp.set("exam", p.exam);
  if (p.read) sp.set("read", p.read);
  if (p.sort) sp.set("sort", p.sort);
  if (p.q) sp.set("q", p.q);
  if (p.date) sp.set("date", p.date);
  if (p.from) sp.set("from", p.from);
  if (p.to) sp.set("to", p.to);
  return sp;
}

/** Page URL query ("?…" or ""), fixed key order; `tab=today` is implicit. */
export function affairsQueryString(p: AffairsQuery): string {
  const s = serialise(p, true).toString();
  return s ? `?${s}` : "";
}

/** API query for the feed endpoint (always carries `tab`). */
export function feedApiPath(p: AffairsQuery, limit?: number): string {
  const sp = serialise({ ...p, tab: p.tab }, false);
  const out = new URLSearchParams({ tab: p.tab === "digests" ? "today" : p.tab });
  sp.forEach((v, k) => out.set(k, v));
  if (limit) out.set("limit", String(limit));
  if (p.cursor) out.set("cursor", p.cursor);
  return `/affairs/articles?${out.toString()}`;
}

/** True when any filter (not the tab) is set. */
export function hasFilters(p: AffairsQuery): boolean {
  return Boolean(p.source || p.gs || p.subject || p.exam || p.read || p.sort || p.q || p.date || p.from || p.to);
}
