import { addDaysISO, dayRange, localDateOf } from '../common/dates';

export const MIN_NOTICE_HOURS = 12;
export const HORIZON_DAYS = 30;

export interface SlotRule {
  weekday: number; // 0 = Monday
  startMinute: number;
  endMinute: number; // up to 1440
}

export interface GenerateSlotsInput {
  rules: SlotRule[];
  blockedDates: string[]; // YYYY-MM-DD in the mentor's tz
  booked: { start: Date; end: Date }[];
  sessionMinutes: number;
  tz: string;
  from: Date;
  to: Date;
  now: Date;
}

const MIN = 60_000;

/**
 * Pure slot generator. Windows are placed as local-day-start + minutes, which is exact for
 * fixed-offset zones such as Asia/Kolkata; DST zones would need wall-clock handling instead.
 */
export function generateSlots(input: GenerateSlotsInput): { start: Date; end: Date }[] {
  const { rules, blockedDates, booked, sessionMinutes, tz, now } = input;
  if (rules.length === 0 || sessionMinutes <= 0) return [];
  const lo = Math.max(input.from.getTime(), now.getTime() + MIN_NOTICE_HOURS * 3_600_000);
  const hi = Math.min(input.to.getTime(), now.getTime() + HORIZON_DAYS * 86_400_000);
  if (lo >= hi) return [];

  const blocked = new Set(blockedDates);
  const out: { start: Date; end: Date }[] = [];
  const lastDate = localDateOf(new Date(hi), tz);
  for (let date = localDateOf(new Date(lo), tz); date <= lastDate; date = addDaysISO(date, 1)) {
    if (blocked.has(date)) continue;
    const [y, m, d] = date.split('-').map(Number);
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    const dayStart = dayRange(date, tz).start.getTime();
    for (const r of rules) {
      if (r.weekday !== weekday) continue;
      for (let s = r.startMinute; s + sessionMinutes <= r.endMinute; s += sessionMinutes) {
        const start = dayStart + s * MIN;
        const end = start + sessionMinutes * MIN;
        if (start < lo || end > hi) continue;
        if (booked.some((b) => start < b.end.getTime() && end > b.start.getTime())) continue;
        out.push({ start: new Date(start), end: new Date(end) });
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
