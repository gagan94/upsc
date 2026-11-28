import { generateSlots, HORIZON_DAYS, MIN_NOTICE_HOURS } from './slots';

const tz = 'Asia/Kolkata';
const now = new Date('2026-12-01T00:00:00Z'); // Tuesday
const from = new Date('2026-12-01T00:00:00Z');
const to = new Date('2027-01-31T00:00:00Z');
const MON = 0;
// First Monday in horizon: 2026-12-07
const base = { rules: [{ weekday: MON, startMinute: 18 * 60 + 30, endMinute: 20 * 60 }], blockedDates: [], booked: [], sessionMinutes: 30, tz, from, to, now };
const starts = (s: { start: Date }[]) => s.map((x) => x.start.toISOString());

describe('generateSlots', () => {
  it('exposes constants', () => {
    expect(MIN_NOTICE_HOURS).toBe(12);
    expect(HORIZON_DAYS).toBe(30);
  });

  it('generates grid slots from window start', () => {
    const s = generateSlots({ ...base, to: new Date('2026-12-08T00:00:00Z') });
    expect(starts(s)).toEqual(['2026-12-07T13:00:00.000Z', '2026-12-07T13:30:00.000Z', '2026-12-07T14:00:00.000Z']);
    expect(s[2].end.toISOString()).toBe('2026-12-07T14:30:00.000Z');
  });

  it('window ending at 24:00 ends at midnight IST', () => {
    const s = generateSlots({ ...base, rules: [{ weekday: MON, startMinute: 23 * 60, endMinute: 24 * 60 }], to: new Date('2026-12-08T00:00:00Z') });
    expect(s).toHaveLength(2);
    expect(s[1].end.toISOString()).toBe('2026-12-07T18:30:00.000Z');
  });

  it('blocked date removes that day', () => {
    const s = generateSlots({ ...base, blockedDates: ['2026-12-07'], to: new Date('2026-12-15T00:00:00Z') });
    expect(starts(s).every((x) => x.startsWith('2026-12-14'))).toBe(true);
    expect(s).toHaveLength(3);
  });

  it('booking overlapping middle slot removes only it', () => {
    const s = generateSlots({ ...base, to: new Date('2026-12-08T00:00:00Z'), booked: [{ start: new Date('2026-12-07T13:30:00Z'), end: new Date('2026-12-07T14:00:00Z') }] });
    expect(starts(s)).toEqual(['2026-12-07T13:00:00.000Z', '2026-12-07T14:00:00.000Z']);
  });

  it('booking offset by 15 min removes the two slots it touches', () => {
    const s = generateSlots({ ...base, to: new Date('2026-12-08T00:00:00Z'), booked: [{ start: new Date('2026-12-07T13:15:00Z'), end: new Date('2026-12-07T13:45:00Z') }] });
    expect(starts(s)).toEqual(['2026-12-07T14:00:00.000Z']);
  });

  it('drops slots inside min notice', () => {
    const rules = [{ weekday: 1, startMinute: 0, endMinute: 24 * 60 }]; // Tuesday 2026-12-01 IST
    const s = generateSlots({ ...base, rules, sessionMinutes: 60, to: new Date('2026-12-02T00:00:00Z') });
    // now+12h = 12:00Z; Tuesday IST day spans 11-30T18:30Z..12-01T18:30Z
    expect(s[0].start.toISOString()).toBe('2026-12-01T12:30:00.000Z'); // grid anchored at 00:00 IST = 18:30Z
    expect(s[s.length - 1].end.toISOString()).toBe('2026-12-01T18:30:00.000Z');
  });

  it('drops slots past horizon', () => {
    const s = generateSlots({ ...base, to: new Date('2027-03-01T00:00:00Z') });
    // horizon ends 2026-12-31T00:00Z; Mondays: 7,14,21,28 Dec
    expect(s).toHaveLength(12);
    expect(starts(s).every((x) => x < '2026-12-31')).toBe(true);
  });

  it('returns [] for from > to or empty rules', () => {
    expect(generateSlots({ ...base, from: new Date('2026-12-10T00:00:00Z'), to: new Date('2026-12-09T00:00:00Z') })).toEqual([]);
    expect(generateSlots({ ...base, rules: [] })).toEqual([]);
  });

  it('drops partial trailing slot', () => {
    const s = generateSlots({ ...base, sessionMinutes: 45, to: new Date('2026-12-08T00:00:00Z') });
    expect(starts(s)).toEqual(['2026-12-07T13:00:00.000Z', '2026-12-07T13:45:00.000Z']);
  });
});
