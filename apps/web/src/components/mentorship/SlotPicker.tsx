"use client";

import { useEffect, useMemo, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { dayLabel, groupSlotsByDay, slotTimeLabel, STRIP_PAGE, stripDays } from "@/lib/slot-days";
import type { SlotView } from "@/lib/types";

export function SlotPicker({
  mentorId,
  selected,
  onSelect,
  reloadKey,
}: {
  mentorId: string;
  selected: SlotView | null;
  onSelect: (slot: SlotView) => void;
  /** Bump to re-fetch the slots (after a lost race). */
  reloadKey: number;
}) {
  const days = useMemo(() => stripDays(), []);
  const [slots, setSlots] = useState<SlotView[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(0);
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    apiFetch<{ slots: SlotView[] }>(`/mentors/${mentorId}/slots?from=${days[0]}&to=${days[days.length - 1]}`)
      .then((r) => !cancelled && setSlots(r.slots))
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [mentorId, days, reloadKey, retry]);

  const byDay = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);
  const visible = days.slice(page * STRIP_PAGE, page * STRIP_PAGE + STRIP_PAGE);
  const pages = Math.ceil(days.length / STRIP_PAGE);
  const activeDay = day && byDay.has(day) ? day : null;

  if (error)
    return (
      <Banner tone="error">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>We couldn&apos;t load open slots.</span>
          <Button variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      </Banner>
    );
  if (slots === null) return <Skeleton className="h-24 w-full" />;
  if (slots.length === 0) return <p className="text-sm text-muted">No open slots in the next two weeks. Check back soon.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" aria-label="Previous 7 days" disabled={page === 0} onClick={() => setPage(page - 1)}>
          ‹
        </Button>
        <div className="grid flex-1 grid-cols-7 gap-1" role="group" aria-label="Pick a date">
          {visible.map((k) => {
            const { weekday, date } = dayLabel(k);
            const has = byDay.has(k);
            return (
              <button
                key={k}
                type="button"
                disabled={!has}
                aria-pressed={activeDay === k}
                aria-label={`${weekday} ${date}`}
                onClick={() => setDay(k)}
                className={`flex flex-col items-center rounded-control border px-1 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40 ${activeDay === k ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
              >
                <span>{weekday}</span>
                <span className="font-semibold">{date}</span>
              </button>
            );
          })}
        </div>
        <Button variant="secondary" size="sm" aria-label="Next 7 days" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
          ›
        </Button>
      </div>
      {activeDay ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Open times (IST)">
          {byDay.get(activeDay)!.map((s) => (
            <button
              key={s.start}
              type="button"
              aria-pressed={selected?.start === s.start}
              onClick={() => onSelect(s)}
              className={`rounded-control border px-3 py-1.5 text-sm font-semibold ${selected?.start === s.start ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
            >
              {slotTimeLabel(s.start)}
            </button>
          ))}
          <span className="self-center text-xs text-muted">IST</span>
        </div>
      ) : (
        <p className="text-sm text-muted">Pick a date to see open times (IST).</p>
      )}
    </div>
  );
}
