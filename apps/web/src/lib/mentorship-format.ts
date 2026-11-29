// Neutral (no "use client"): shared by server pages and client components. All student-facing times are IST.
const IST = "Asia/Kolkata";

/** e.g. "Tue 8 Dec, 6:30 pm IST" */
export function formatSessionTime(iso: string): string {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}, ${get("hour")}:${get("minute")} ${get("dayPeriod").toLowerCase()} IST`;
}

export function starsLabel(avg: number | null, count: number): string {
  if (avg === null || count === 0) return "New mentor · No ratings yet";
  return `★ ${avg.toFixed(1)} · ${count} ${count === 1 ? "rating" : "ratings"}`;
}
