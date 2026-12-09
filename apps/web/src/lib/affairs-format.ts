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

/** First and last IST calendar day of "YYYY-MM". */
export function monthRange(ym: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}

/** "2026-12-14" → "Mon 14 Dec". */
export function formatDayHeading(day: string): string {
  return formatArticleDate(`${day}T12:00:00+05:30`);
}

/** "2026-09-28"–"2026-10-04" → "28 Sep–04 Oct". */
export function formatPeriod(start: string, end: string): string {
  const s = (d: string) => `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
  return `${s(start)}–${s(end)}`;
}
