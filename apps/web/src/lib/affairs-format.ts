// Neutral (no "use client"): formatting helpers for Current Affairs.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const IST_OFFSET_MS = 330 * 60000;

/** "Mon 14 Dec" in IST. */
export function formatArticleDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** IST calendar date (YYYY-MM-DD) of an instant. */
export function istDay(iso: string): string {
  return new Date(new Date(iso).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

const SOURCE_LABEL: Record<string, string> = { the_hindu: "The Hindu", indian_express: "Indian Express", pib: "PIB" };
export const SOURCE_OPTIONS = [
  { value: "the_hindu", label: "The Hindu" },
  { value: "indian_express", label: "Indian Express" },
  { value: "pib", label: "PIB" },
];

export function sourceLabel(source: string): string {
  return SOURCE_LABEL[source] ?? source;
}

const ROMAN: Record<string, string> = { "1": "I", "2": "II", "3": "III", "4": "IV" };
/** "GS2" → "GS II"; other values pass through. */
export function gsLabel(gs: string): string {
  const m = /^GS([1-4])$/.exec(gs);
  return m ? `GS ${ROMAN[m[1]]}` : gs;
}

export function readTimeLabel(minutes: number): string {
  return `${minutes} min read`;
}
