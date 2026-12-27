import {
  daysOverdue,
  isDueToday,
  LEARN_MINUTES,
  MIN_EASE,
  MISTAKE_LADDER,
  overdueRatio,
  schedule,
  START_EASE,
  type CardKind,
  type Rating,
  type Sched,
} from './scheduler';
import { isValidTimeZone, localDateKey, startOfLocalDay, tzOffsetMs } from './time';

const IST = 'Asia/Kolkata';
// 2026-12-20 10:30 IST (05:00 UTC)
const NOW = new Date('2026-12-20T05:00:00Z');
const day = (n: number, tz = IST, now = NOW) => startOfLocalDay(now, tz, n).toISOString();
const base = (o: Partial<Sched> = {}): Sched & { type: CardKind } => ({
  type: 'qa',
  state: 'new',
  intervalDays: 0,
  ease: START_EASE,
  reps: 0,
  lapses: 0,
  ...o,
});
const review = (o: Partial<Sched> = {}) => base({ state: 'review', intervalDays: 10, ease: 2.5, reps: 4, ...o });

describe('time zone days', () => {
  it('knows the offset of Asia/Kolkata and UTC', () => {
    expect(tzOffsetMs(NOW, IST)).toBe(19_800_000);
    expect(tzOffsetMs(NOW, 'UTC')).toBe(0);
  });
  it('starts a local day at 18:30 UTC the evening before, for IST', () => {
    expect(day(0)).toBe('2026-12-19T18:30:00.000Z');
    expect(day(1)).toBe('2026-12-20T18:30:00.000Z');
    expect(day(4)).toBe('2026-12-23T18:30:00.000Z');
  });
  it('late at night IST is still the same local day, early morning IST is already the next', () => {
    expect(day(0, IST, new Date('2026-12-20T18:29:00Z'))).toBe('2026-12-19T18:30:00.000Z');
    expect(day(0, IST, new Date('2026-12-20T18:31:00Z'))).toBe('2026-12-20T18:30:00.000Z');
  });
  it('handles a zone with daylight saving (New York, spring forward 2027-03-14)', () => {
    const before = new Date('2027-03-13T15:00:00Z');
    expect(startOfLocalDay(before, 'America/New_York', 0).toISOString()).toBe('2027-03-13T05:00:00.000Z');
    expect(startOfLocalDay(before, 'America/New_York', 1).toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(startOfLocalDay(before, 'America/New_York', 2).toISOString()).toBe('2027-03-15T04:00:00.000Z');
  });
  it('validates zone names and formats local dates', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
    expect(localDateKey(new Date('2026-12-20T20:00:00Z'), IST)).toBe('2026-12-21');
  });
});

describe('schedule: new and learning cards', () => {
  it.each([
    ['again', 'learning', 0],
    ['hard', 'review', 1],
    ['good', 'review', 1],
    ['easy', 'review', 4],
  ] as [Rating, string, number][])('new card rated %s -> %s, interval %i', (rating, state, interval) => {
    const r = schedule(base(), rating, NOW, IST);
    expect(r.state).toBe(state);
    expect(r.intervalDays).toBe(interval);
    if (rating === 'again') expect(r.dueAt.getTime()).toBe(NOW.getTime() + LEARN_MINUTES * 60_000);
    else expect(r.dueAt.toISOString()).toBe(day(interval));
  });
  it('a new card keeps the starting ease and counts one rep', () => {
    const r = schedule(base(), 'good', NOW, IST);
    expect(r).toMatchObject({ ease: START_EASE, reps: 1, lapses: 0 });
  });
  it('a learning card that is Again stays learning, 10 minutes out, with no lapse', () => {
    const r = schedule(base({ state: 'learning' }), 'again', NOW, IST);
    expect(r).toMatchObject({ state: 'learning', lapses: 0 });
    expect(r.dueAt.getTime() - NOW.getTime()).toBe(600_000);
  });
  it.each([
    ['hard', 1],
    ['good', 1],
    ['easy', 4],
  ] as [Rating, number][])('a learning card rated %s graduates with interval %i', (rating, interval) => {
    expect(schedule(base({ state: 'learning' }), rating, NOW, IST)).toMatchObject({ state: 'review', intervalDays: interval });
  });
});

describe('schedule: review cards', () => {
  it('Again: relearning, lapse +1, ease -0.20, interval 1, back in 10 minutes', () => {
    const r = schedule(review(), 'again', NOW, IST);
    expect(r).toMatchObject({ state: 'relearning', lapses: 1, ease: 2.3, intervalDays: 1 });
    expect(r.dueAt.getTime() - NOW.getTime()).toBe(600_000);
  });
  it('Again never takes ease below the floor', () => {
    expect(schedule(review({ ease: 1.35 }), 'again', NOW, IST).ease).toBe(MIN_EASE);
    expect(schedule(review({ ease: MIN_EASE }), 'again', NOW, IST).ease).toBe(MIN_EASE);
  });
  it('Hard: interval x1.2, ease -0.15', () => {
    expect(schedule(review({ intervalDays: 10 }), 'hard', NOW, IST)).toMatchObject({ intervalDays: 12, ease: 2.35, state: 'review' });
  });
  it('Hard on a 1-day card stays at 1 day', () => {
    expect(schedule(review({ intervalDays: 1 }), 'hard', NOW, IST).intervalDays).toBe(1);
  });
  it('Good: interval x ease', () => {
    const r = schedule(review({ intervalDays: 10, ease: 2.5 }), 'good', NOW, IST);
    expect(r).toMatchObject({ intervalDays: 25, ease: 2.5 });
    expect(r.dueAt.toISOString()).toBe(day(25));
  });
  it('Easy: interval x ease x 1.3, ease +0.15', () => {
    expect(schedule(review({ intervalDays: 10, ease: 2.5 }), 'easy', NOW, IST)).toMatchObject({ intervalDays: 33, ease: 2.65 });
  });
  it('Good always moves at least one day further out, even with a low ease', () => {
    expect(schedule(review({ intervalDays: 1, ease: 1.3 }), 'good', NOW, IST).intervalDays).toBe(2);
  });
  it('Easy is never sooner than Good', () => {
    for (const i of [1, 2, 5, 13, 40, 200]) {
      const g = schedule(review({ intervalDays: i }), 'good', NOW, IST).intervalDays;
      const e = schedule(review({ intervalDays: i }), 'easy', NOW, IST).intervalDays;
      expect(e).toBeGreaterThanOrEqual(g);
    }
  });
  it('reps count up and lapses are untouched on a pass', () => {
    expect(schedule(review({ reps: 4, lapses: 2 }), 'good', NOW, IST)).toMatchObject({ reps: 5, lapses: 2 });
  });
});

describe('schedule: relearning', () => {
  it.each([
    ['hard', 1],
    ['good', 1],
    ['easy', 3],
  ] as [Rating, number][])('a lapsed card rated %s returns to review at %i day(s), keeping its lowered ease', (rating, interval) => {
    const r = schedule(base({ state: 'relearning', ease: 2.3, lapses: 1, reps: 4 }), rating, NOW, IST);
    expect(r).toMatchObject({ state: 'review', intervalDays: interval, ease: 2.3, lapses: 1 });
  });
  it('Again while relearning stays relearning and does not count another lapse', () => {
    expect(schedule(base({ state: 'relearning', ease: 2.3, lapses: 1 }), 'again', NOW, IST)).toMatchObject({ state: 'relearning', lapses: 1, ease: 2.3 });
  });
});

describe('schedule: mistake cards (1, 3, 7 days whatever the ease)', () => {
  const m = (o: Partial<Sched> = {}) => ({ ...base(o), type: 'mistake' as CardKind });
  it('walks the ladder 1 -> 3 -> 7 on Good, ignoring ease', () => {
    let c = m();
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = schedule({ ...c, ease: i === 1 ? 1.3 : 2.5 }, 'good', NOW, IST);
      seen.push(r.intervalDays);
      c = { ...m(), ...r };
    }
    expect(seen).toEqual([...MISTAKE_LADDER]);
  });
  it('Easy does not skip rungs on a mistake card', () => {
    expect(schedule(m(), 'easy', NOW, IST).intervalDays).toBe(1);
    expect(schedule(m({ state: 'review', intervalDays: 1, reps: 1 }), 'easy', NOW, IST).intervalDays).toBe(3);
  });
  it('after the ladder it follows the normal rule', () => {
    expect(schedule(m({ state: 'review', intervalDays: 7, reps: 3 }), 'good', NOW, IST).intervalDays).toBe(18);
  });
  it('a lapse sends it back to the bottom rung', () => {
    const lapsed = schedule(m({ state: 'review', intervalDays: 7, reps: 3 }), 'again', NOW, IST);
    expect(lapsed.reps).toBe(0);
    expect(schedule({ ...m(), ...lapsed }, 'good', NOW, IST)).toMatchObject({ intervalDays: 1, state: 'review' });
  });
});

describe('invariants (property style, deterministic grid)', () => {
  const states: Sched['state'][] = ['new', 'learning', 'review', 'relearning'];
  const ratings: Rating[] = ['again', 'hard', 'good', 'easy'];
  const kinds: CardKind[] = ['qa', 'cloze', 'mistake'];
  const eases = [1.3, 1.8, 2.5, 3.1];
  const intervals = [0, 1, 2, 7, 30, 180];
  const cases = states.flatMap((state) =>
    kinds.flatMap((type) => eases.flatMap((ease) => intervals.map((intervalDays) => ({ state, type, ease, intervalDays, reps: 3, lapses: 1 })))),
  );

  it('never schedules in the past, keeps ease >= floor, and gives whole-day intervals for passes', () => {
    for (const c of cases)
      for (const r of ratings) {
        const n = schedule(c, r, NOW, IST);
        expect(n.dueAt.getTime()).toBeGreaterThan(NOW.getTime() - 24 * 3600_000);
        expect(n.ease).toBeGreaterThanOrEqual(MIN_EASE);
        expect(n.reps).toBeGreaterThanOrEqual(0);
        if (r !== 'again') expect(Number.isInteger(n.intervalDays) && n.intervalDays >= 1).toBe(true);
      }
  });
  it('Good and Easy never bring a review card back sooner than it was', () => {
    for (const c of cases.filter((x) => x.state === 'review' && x.type !== 'mistake' && x.intervalDays >= 1))
      for (const r of ['good', 'easy'] as Rating[]) expect(schedule(c, r, NOW, IST).intervalDays).toBeGreaterThan(c.intervalDays);
  });
  it('Again always means a lapse-style state and a 10 minute return', () => {
    for (const c of cases) {
      const n = schedule(c, 'again', NOW, IST);
      expect(['learning', 'relearning']).toContain(n.state);
      expect(n.dueAt.getTime() - NOW.getTime()).toBe(600_000);
    }
  });
  it('is deterministic', () => {
    for (const c of cases.slice(0, 40)) expect(schedule(c, 'good', NOW, IST)).toEqual(schedule(c, 'good', NOW, IST));
  });
});

describe('due dates', () => {
  it('a card due at the start of today is due today; tomorrow is not', () => {
    expect(isDueToday(new Date(day(0)), NOW, IST)).toBe(true);
    expect(isDueToday(new Date(day(1)), NOW, IST)).toBe(false);
    expect(isDueToday(new Date(NOW.getTime() - 5 * 86_400_000), NOW, IST)).toBe(true);
  });
  it('counts whole local days overdue', () => {
    expect(daysOverdue(new Date(day(0)), NOW, IST)).toBe(0);
    expect(daysOverdue(new Date(day(1)), NOW, IST)).toBe(0);
    expect(daysOverdue(new Date(day(-1)), NOW, IST)).toBe(1);
    expect(daysOverdue(new Date(day(-3)), NOW, IST)).toBe(3);
  });
  it('ranks a short card that is late above a long card that is equally late', () => {
    expect(overdueRatio(new Date(day(-3)), 1, NOW, IST)).toBeGreaterThan(overdueRatio(new Date(day(-3)), 30, NOW, IST));
  });
});
