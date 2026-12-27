/** Day arithmetic in a user's time zone (IANA name). No libraries: Intl gives the zone's offset for any instant. */

const parts = (d: Date, tz: string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const p of new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(d))
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
};

/** Offset of `tz` from UTC at instant `d`, in ms (positive east of Greenwich). */
export function tzOffsetMs(d: Date, tz: string): number {
  const p = parts(d, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(d.getTime() / 1000) * 1000;
}

/** The instant at which local day (now's local date + `plusDays`) starts in `tz`. */
export function startOfLocalDay(now: Date, tz: string, plusDays = 0): Date {
  const p = parts(now, tz);
  const guess = Date.UTC(p.year, p.month - 1, p.day + plusDays);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  t = guess - tzOffsetMs(new Date(t), tz); // second pass: correct when the offset changes between the guess and the answer
  return new Date(t);
}

export const isValidTimeZone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** `YYYY-MM-DD` of an instant in `tz`. */
export function localDateKey(d: Date, tz: string): string {
  const p = parts(d, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
