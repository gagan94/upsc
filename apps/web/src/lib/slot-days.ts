// Neutral (no "use client"): date-strip maths for the slot picker. All days are IST calendar dates (YYYY-MM-DD).
import type { SlotView } from "./types";

const IST = "Asia/Kolkata";
export const STRIP_DAYS = 14;
export const STRIP_PAGE = 7;

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" });

/** IST calendar date of an instant. */
export function dayKeyIst(iso: string | Date): string {
  return dateFmt.format(typeof iso === "string" ? new Date(iso) : iso);
}

/** Add whole days to a YYYY-MM-DD key (calendar arithmetic, zone-free). */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 14 consecutive IST dates starting today (IST). */
export function stripDays(now: Date = new Date()): string[] {
  const today = dayKeyIst(now);
  return Array.from({ length: STRIP_DAYS }, (_, i) => addDays(today, i));
}

export function groupSlotsByDay(slots: SlotView[]): Map<string, SlotView[]> {
  const out = new Map<string, SlotView[]>();
  for (const s of slots) {
    const k = dayKeyIst(s.start);
    const list = out.get(k);
    if (list) list.push(s);
    else out.set(k, [s]);
  }
  return out;
}

/** e.g. "6:30 pm" (IST). */
export function slotTimeLabel(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod").toLowerCase()}`;
}

/** Strip button parts for a date key: weekday short + "9 Dec". */
export function dayLabel(key: string): { weekday: string; date: string } {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", ...o }).format(dt);
  return { weekday: f({ weekday: "short" }), date: f({ day: "numeric", month: "short" }) };
}
