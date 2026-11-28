import Link from "next/link";
import type { BookingView } from "@/lib/types";
import { SessionCard } from "./SessionCard";

export function SessionsList({ bookings, mode }: { bookings: BookingView[]; mode: "upcoming" | "history" }) {
  if (bookings.length === 0) {
    return (
      <div className="rounded-card border border-border bg-surface p-8 text-center">
        {mode === "upcoming" ? (
          <p className="text-sm text-muted">
            No sessions yet —{" "}
            <Link href="/mentorship?tab=mentors" className="font-semibold text-primary hover:underline">
              Find a mentor
            </Link>
          </p>
        ) : (
          <p className="text-sm text-muted">No completed sessions yet.</p>
        )}
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3" aria-label={mode === "upcoming" ? "Upcoming sessions" : "Past sessions"}>
      {bookings.map((b) => (
        <SessionCard key={b.id} booking={b} mode={mode} />
      ))}
    </ul>
  );
}
