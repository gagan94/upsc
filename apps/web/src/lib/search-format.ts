// Neutral (no "use client"): used by server pages and client components alike.
import type { SearchResponse, SearchResult } from "./types";

export const MIN_QUERY = 2;
export const SEARCH_TABS = [
  { id: "all", label: "All" },
  { id: "lessons", label: "Lessons" },
  { id: "notes", label: "Notes" },
  { id: "questions", label: "Questions" },
] as const;
export type SearchType = (typeof SEARCH_TABS)[number]["id"];

export function isSearchType(v: string | undefined): v is SearchType {
  return SEARCH_TABS.some((t) => t.id === v);
}

export const TYPE_LABEL: Record<SearchResult["type"], string> = {
  note: "Note",
  lesson: "Lesson",
  question: "Question",
};

/** Trimmed query, or "" when it is too short to search. */
export function usableQuery(q: string): string {
  const t = q.trim();
  return t.length >= MIN_QUERY ? t : "";
}

export function searchApiPath(
  q: string,
  type: SearchType,
  cursor?: string,
  scope: { subject?: string; topic?: string } = {},
): string {
  const sp = new URLSearchParams({ q, type });
  if (scope.subject) sp.set("subject", scope.subject);
  if (scope.topic) sp.set("topic", scope.topic);
  if (cursor) sp.set("cursor", cursor);
  return `/search?${sp.toString()}`;
}

export function searchPagePath(
  q: string,
  type: SearchType = "all",
  scope: { subject?: string; topic?: string } = {},
): string {
  const sp = new URLSearchParams({ q });
  if (type !== "all") sp.set("type", type);
  if (scope.subject) sp.set("subject", scope.subject);
  if (scope.topic) sp.set("topic", scope.topic);
  return `/search?${sp.toString()}`;
}

export function tabCount(
  counts: SearchResponse["counts"] | null,
  tab: SearchType,
): number | null {
  if (!counts) return null;
  if (tab === "all") return counts.notes + counts.lessons + counts.questions;
  return counts[tab];
}
