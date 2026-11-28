// Neutral (no "use client"): query building and option lists for the mentor directory.
import type { MentorCard } from "./types";

export interface MentorFilters {
  q: string;
  expertise: string;
  language: string;
}
export const EMPTY_FILTERS: MentorFilters = { q: "", expertise: "", language: "" };

/** API path for `GET /mentors` with only the set filters (and cursor) encoded. */
export function buildMentorsQuery(f: MentorFilters, cursor?: string | null): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.expertise) p.set("expertise", f.expertise);
  if (f.language) p.set("language", f.language);
  if (cursor) p.set("cursor", cursor);
  const s = p.toString();
  return s ? `/mentors?${s}` : "/mentors";
}

const sortedUnion = (lists: string[][]): string[] => [...new Set(lists.flat())].sort((a, b) => a.localeCompare(b));

/** Expertise and language option lists: the sorted union over the given cards. */
export function optionsFromCards(cards: MentorCard[]): { expertise: string[]; languages: string[] } {
  return { expertise: sortedUnion(cards.map((c) => c.expertiseTags)), languages: sortedUnion(cards.map((c) => c.languages)) };
}
