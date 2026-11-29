import Link from "next/link";
import { formatSessionTime } from "@/lib/mentorship-format";
import type { BookingView } from "@/lib/types";

export function MentorUpcoming({ bookings }: { bookings: BookingView[] }) {
  if (bookings.length === 0) return <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">No upcoming sessions. Students can book you once your availability is set.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {bookings.map((b) => (
        <li key={b.id} className="rounded-card border border-border bg-surface p-4">
          <h3 className="text-base font-semibold text-text">{b.student.name}</h3>
          <p className="mt-1 text-sm text-muted">{formatSessionTime(b.startAt)}</p>
          <p className="mt-2 break-words text-sm text-text">{b.goal}</p>
          <Link href={`/mentorship/room/${b.id}`} className="mt-3 inline-block rounded-control bg-primary px-3 py-1.5 text-sm font-semibold text-primary-text">
            Join session
          </Link>
        </li>
      ))}
    </ul>
  );
}
