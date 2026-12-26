// Neutral (no "use client"): used by server pages and client components alike.
export const NOTE_SORTS = ["updated", "created", "title"] as const;
export type NoteSort = (typeof NOTE_SORTS)[number];

export function isNoteSort(v: string | undefined): v is NoteSort {
  return (NOTE_SORTS as readonly string[]).includes(v ?? "");
}

export interface NotesQuery {
  notebook?: string;
  subject?: string;
  topic?: string;
  tag?: string;
  hasSources?: boolean;
  q?: string;
  sort?: NoteSort;
  deleted?: boolean;
  cursor?: string;
}

/** Query string (with a leading "?", or "" when empty) in a fixed key order. */
export function notesQueryString(p: NotesQuery): string {
  const sp = new URLSearchParams();
  if (p.notebook) sp.set("notebook", p.notebook);
  if (p.subject) sp.set("subject", p.subject);
  if (p.topic) sp.set("topic", p.topic);
  if (p.tag) sp.set("tag", p.tag);
  if (p.hasSources) sp.set("hasSources", "true");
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

import type { Breadcrumb, NodeRef, SourceExcerpt } from "./types";

/** "Subject › Topic" (whatever is known), or "" when neither is. */
export function topicPath(subject: NodeRef | null | undefined, topic: NodeRef | null | undefined): string {
  return [subject?.title, topic?.title].filter(Boolean).join(" › ");
}

/** "Section 2: Compare and connect", "Section 2" or the heading alone; "" when the lesson section is unknown. */
export function lessonSectionLabel(index: number | null | undefined, heading: string | null | undefined): string {
  if (index != null) return heading ? `Section ${index + 1}: ${heading}` : `Section ${index + 1}`;
  return heading ?? "";
}

/** Where a saved excerpt came from: "Indian Polity › Historical Background · The Company Rule · Section 2: Compare and connect". */
export function excerptLine(x: Pick<SourceExcerpt, "subject" | "topic" | "lessonTitle" | "lessonSection">): string {
  return [topicPath(x.subject, x.topic), x.lessonTitle, lessonSectionLabel(x.lessonSection.index, x.lessonSection.heading)].filter(Boolean).join(" · ");
}

/**
 * Where a search hit lives, most general first: "Indian Polity › Historical Background · The Company Rule · Section 2: Reforms"
 * for lesson text and saved excerpts. The note and section it sits in are shown separately.
 */
export function breadcrumbLine(b: Breadcrumb): string {
  const l = b.lesson;
  return [topicPath(b.subject, b.topic), l?.title, l ? lessonSectionLabel(l.sectionIndex, l.sectionHeading) : ""].filter(Boolean).join(" · ");
}

import type { NoteDoc } from "./types";

/** A copy of a doc without saved-excerpt blocks (those belong to one section on the server and cannot be copied by hand). */
export function stripExcerpts(doc: NoteDoc): NoteDoc {
  const content = doc.content.filter((n) => n.type !== "sourceExcerpt");
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}
