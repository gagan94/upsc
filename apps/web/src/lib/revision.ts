// Neutral (no "use client"): used by server pages and client components alike.
import type { CardState, Rating, RevisionCard } from "./types";

export const RATINGS: { rating: Rating; label: string; hint: string; key: string }[] = [
  { rating: "again", label: "Forgot", hint: "Once more this session", key: "1" },
  { rating: "hard", label: "Partly", hint: "A little later", key: "2" },
  { rating: "good", label: "Remembered", hint: "Next time", key: "3" },
  { rating: "easy", label: "Easy", hint: "Much later", key: "4" },
];

/** Matches the API: a card forgotten this often in one session leaves it. */
export const MAX_FORGOT_PER_SESSION = 2;

export const CARD_TYPE_LABEL: Record<RevisionCard["type"], string> = { qa: "Question", cloze: "Fill the blank", mistake: "Mistake" };

export const STATE_LABEL: Record<CardState, string> = {
  new: "New",
  learning: "Learning",
  review: "Review",
  relearning: "Relearning",
  suspended: "Suspended",
  archived: "Archived",
};

export const FILTERS = [
  { id: "today", label: "Due today" },
  { id: "overdue", label: "Overdue" },
  { id: "upcoming", label: "Upcoming" },
  { id: "all", label: "All" },
] as const;
export type CardFilter = (typeof FILTERS)[number]["id"];
export const isCardFilter = (v: string | undefined): v is CardFilter => FILTERS.some((f) => f.id === v);

/** The API query for a filter chip. "All" lists every live card, not just the active ones. */
export const CARD_TYPE_OPTIONS = [
  { value: "", label: "All types" },
  { value: "qa", label: "Question" },
  { value: "cloze", label: "Fill the blank" },
  { value: "mistake", label: "Mistake" },
];

export function cardsQuery(filter: CardFilter, extra: { q?: string; type?: string; subject?: string; cursor?: string } = {}): string {
  const sp = new URLSearchParams();
  if (filter !== "all") sp.set("due", filter);
  if (extra.q) sp.set("q", extra.q);
  if (extra.type) sp.set("type", extra.type);
  if (extra.subject) sp.set("subject", extra.subject);
  if (extra.cursor) sp.set("cursor", extra.cursor);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** "Today", "Tomorrow", "In 5 days", "3 days overdue" relative to a start-of-day boundary supplied by the caller's clock. */
export function dueLabel(dueAt: string | null, now: Date = new Date(), timeZone = "Asia/Kolkata"): string {
  if (!dueAt) return "Not scheduled";
  const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
  const [dy, dm, dd] = key(new Date(dueAt)).split("-").map(Number);
  const [ny, nm, nd] = key(now).split("-").map(Number);
  const diff = Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ny, nm - 1, nd)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1) return `In ${diff} days`;
  return diff === -1 ? "1 day overdue" : `${-diff} days overdue`;
}

/** Where "Open source" goes for a card. Questions have no page of their own, so they have no link. */
export function sourceUrl(source: NonNullable<RevisionCard["source"]>): string | null {
  const { type, ref } = source;
  switch (type) {
    case "note_source":
      return ref.parentId ? `/notes/${ref.parentId}?source=${ref.id}` : null;
    case "note_section":
      return ref.parentId ? `/notes/${ref.parentId}?section=${ref.id}` : null;
    case "lesson":
      return `/learn/lessons/${ref.id}?block=${(ref.anchor as { blockId?: string } | undefined)?.blockId ?? 0}`;
    case "mistake":
      return "/prelims?tab=mistakes";
    default:
      return null;
  }
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** `12 min`, `45 s`, `1 h 05 min` from milliseconds. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

// ---- ratings queued on the device -----------------------------------------------------------------------------------

export interface QueuedAnswer {
  cardId: string;
  rating: Rating;
  clientSeq: number;
  timeMs: number;
}
const queueKey = (sessionId: string) => `revision-queue:${sessionId}`;

export function readQueue(sessionId: string, storage: Pick<Storage, "getItem"> = localStorage): QueuedAnswer[] {
  try {
    const v = JSON.parse(storage.getItem(queueKey(sessionId)) ?? "[]");
    return Array.isArray(v) ? v.filter((a) => a && typeof a.cardId === "string" && typeof a.clientSeq === "number") : [];
  } catch {
    return [];
  }
}
export function writeQueue(sessionId: string, queue: QueuedAnswer[], storage: Pick<Storage, "setItem" | "removeItem"> = localStorage): void {
  try {
    if (queue.length === 0) storage.removeItem(queueKey(sessionId));
    else storage.setItem(queueKey(sessionId), JSON.stringify(queue));
  } catch {
    /* storage full or blocked: the answer is still sent now; only the offline copy is lost */
  }
}
