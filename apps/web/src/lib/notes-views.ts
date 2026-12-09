// Neutral (no "use client"): used by server pages and client components alike.
export const NOTE_SORTS = ["updated", "created", "title"] as const;
export type NoteSort = (typeof NOTE_SORTS)[number];

export function isNoteSort(v: string | undefined): v is NoteSort {
  return (NOTE_SORTS as readonly string[]).includes(v ?? "");
}

export interface NotesQuery {
  notebook?: string;
  tag?: string;
  q?: string;
  sort?: NoteSort;
  deleted?: boolean;
  cursor?: string;
}

/** Query string (with a leading "?", or "" when empty) in a fixed key order. */
export function notesQueryString(p: NotesQuery): string {
  const sp = new URLSearchParams();
  if (p.notebook) sp.set("notebook", p.notebook);
  if (p.tag) sp.set("tag", p.tag);
  if (p.q) sp.set("q", p.q);
  if (p.sort && p.sort !== "updated") sp.set("sort", p.sort);
  if (p.deleted) sp.set("deleted", "true");
  if (p.cursor) sp.set("cursor", p.cursor);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export interface SnippetPart {
  text: string;
  mark: boolean;
}

/** Splits an API snippet on its `<<` / `>>` markers. Never produces HTML. */
export function splitSnippet(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  const re = /<<([\s\S]*?)>>/g;
  let last = 0;
  for (const m of snippet.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: snippet.slice(last, at), mark: false });
    parts.push({ text: m[1], mark: true });
    last = at + m[0].length;
  }
  if (last < snippet.length) parts.push({ text: snippet.slice(last), mark: false });
  return parts;
}

/** "Updated 3 Dec" style label; falls back to the raw text for an invalid date. */
export function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
