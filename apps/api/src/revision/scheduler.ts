import type { CARD_TYPES, REVIEW_RATINGS } from '../db/schema/revision';
import { startOfLocalDay } from './time';

export const SCHEDULER_VERSION = 1;
export type Rating = (typeof REVIEW_RATINGS)[number];
export type CardKind = (typeof CARD_TYPES)[number];
export type ReviewState = 'new' | 'learning' | 'review' | 'relearning';

export interface Sched {
  state: ReviewState;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
}
export interface Scheduled extends Sched {
  dueAt: Date;
}

export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
export const LEARN_MINUTES = 10;
/** Mistake cards come back after 1, 3 and 7 days whatever their ease, then follow the normal rule. */
export const MISTAKE_LADDER = [1, 3, 7] as const;

const clampEase = (e: number) => Math.max(MIN_EASE, Math.round(e * 100) / 100);
const days = (n: number) => Math.max(1, Math.round(n));

/**
 * The next schedule for a card after one rating. Pure and deterministic (no random fuzz), so it can be replayed from the log.
 * Intervals are whole days; a card due in `n` days is due from the start of that local day in the user's time zone.
 * Again keeps the card in the session loop (due in 10 minutes).
 */
export function schedule(card: Sched & { type: CardKind }, rating: Rating, now: Date, tz: string): Scheduled {
  const at = (n: number) => startOfLocalDay(now, tz, n);
  const soon = () => new Date(now.getTime() + LEARN_MINUTES * 60_000);

  if (rating === 'again') {
    const failedReview = card.state === 'review' || card.state === 'relearning';
    return {
      state: failedReview ? 'relearning' : 'learning',
      intervalDays: failedReview ? 1 : 0,
      ease: card.state === 'review' ? clampEase(card.ease - 0.2) : card.ease,
      reps: card.type === 'mistake' ? 0 : card.reps,
      lapses: card.state === 'review' ? card.lapses + 1 : card.lapses,
      dueAt: soon(),
    };
  }

  // First pass, or coming back from a lapse / the first learning step: fixed small steps.
  if (card.state === 'new' || card.state === 'learning' || card.state === 'relearning') {
    const first = card.type === 'mistake' ? MISTAKE_LADDER[0] : rating === 'easy' ? 4 : 1;
    const interval = card.state === 'relearning' ? (rating === 'easy' ? 3 : 1) : first;
    return {
      state: 'review',
      intervalDays: interval,
      ease: card.state === 'new' ? START_EASE : card.ease,
      reps: card.reps + 1,
      lapses: card.lapses,
      dueAt: at(interval),
    };
  }

  // A review card answered Hard, Good or Easy.
  if (card.type === 'mistake' && card.reps < MISTAKE_LADDER.length) {
    const interval = MISTAKE_LADDER[card.reps];
    return { state: 'review', intervalDays: interval, ease: card.ease, reps: card.reps + 1, lapses: card.lapses, dueAt: at(interval) };
  }
  let ease = card.ease;
  let interval: number;
  if (rating === 'hard') {
    ease = clampEase(ease - 0.15);
    interval = days(card.intervalDays * 1.2);
  } else if (rating === 'good') {
    interval = Math.max(days(card.intervalDays * ease), Math.ceil(card.intervalDays) + 1);
  } else {
    interval = Math.max(days(card.intervalDays * ease * 1.3), Math.ceil(card.intervalDays) + 1);
    ease = clampEase(ease + 0.15);
  }
  return { state: 'review', intervalDays: interval, ease, reps: card.reps + 1, lapses: card.lapses, dueAt: at(interval) };
}

/** Whole days a card is past due at `now` (0 when due today or later). Used to order the queue, most overdue first. */
export function daysOverdue(dueAt: Date, now: Date, tz: string): number {
  const today = startOfLocalDay(now, tz).getTime();
  return dueAt.getTime() < today ? Math.ceil((today - dueAt.getTime()) / 86_400_000) : 0;
}

/** How overdue relative to the interval: a 1-day card 3 days late outranks a 30-day card 3 days late. */
export function overdueRatio(dueAt: Date, intervalDays: number, now: Date, tz: string): number {
  return daysOverdue(dueAt, now, tz) / Math.max(1, intervalDays);
}

/** Whether the card is due by the end of today (the user's day). */
export const isDueToday = (dueAt: Date, now: Date, tz: string): boolean => dueAt.getTime() < startOfLocalDay(now, tz, 1).getTime();
