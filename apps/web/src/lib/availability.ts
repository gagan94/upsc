// Neutral (no "use client"): minute/time helpers for the mentor availability editor. Windows are in IST (mentor timezone).
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const MINUTE_OPTIONS: number[] = Array.from({ length: 97 }, (_, i) => i * 15);

export interface Rule {
  weekday: number;
  startMinute: number;
  endMinute: number;
}

/** 0 -> "12:00 am", 570 -> "9:30 am", 1440 -> "12:00 am (midnight)". */
export function formatMinute(m: number): string {
  if (m >= 1440) return "12:00 am (midnight)";
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${h < 12 ? "am" : "pm"}`;
}

/** First weekday with two overlapping windows (touching windows do not overlap), else null. */
export function findOverlap(rules: Rule[]): number | null {
  for (let d = 0; d < 7; d++) {
    const w = rules.filter((r) => r.weekday === d).sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < w.length; i++) if (w[i].startMinute < w[i - 1].endMinute) return d;
  }
  return null;
}

/** IST calendar date (YYYY-MM-DD) for the given instant. */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
