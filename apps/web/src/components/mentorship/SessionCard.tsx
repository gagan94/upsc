import Link from "next/link";
import { formatSessionTime } from "@/lib/mentorship-format";
import type { BookingView } from "@/lib/types";

const BADGE = "rounded-control border border-border bg-bg px-2 py-0.5 text-xs font-semibold text-muted";
const LINK = "rounded-control px-3 py-1.5 text-sm font-semibold";

export function SessionCard({ booking, mode }: { booking: BookingView; mode: "upcoming" | "history" }) {
  return (
    <li className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-text">{booking.mentor.name}</h3>
        {booking.mentor.isSample ? <span className={BADGE}>Sample profile</span> : null}
      </div>
      <p className="mt-1 text-sm text-muted">{formatSessionTime(booking.startAt)}</p>
      <p className="mt-2 text-sm text-text">{booking.goal}</p>
      {mode === "history" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <span className={BADGE}>{booking.feedbackPublished ? "Feedback available" : "Awaiting feedback"}</span>
          {!booking.reviewed ? <span className={BADGE}>Rate this session</span> : null}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {mode === "upcoming" ? (
          <Link href={`/mentorship/room/${booking.id}`} className={`${LINK} bg-primary text-primary-text`}>
            Join session
          </Link>
        ) : null}
        <Link href={`/mentorship/sessions/${booking.id}`} className={`${LINK} border border-border bg-surface text-text`}>
          View details
        </Link>
      </div>
    </li>
  );
}
