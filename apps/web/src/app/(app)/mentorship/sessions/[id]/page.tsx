import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { FeedbackPanel } from "@/components/mentorship/FeedbackPanel";
import { ReviewForm } from "@/components/mentorship/ReviewForm";
import { ApiError } from "@/lib/api";
import { formatSessionTime } from "@/lib/mentorship-format";
import { serverApi } from "@/lib/server-api";
import type { BookingView, FeedbackView, UserView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function SessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eid = encodeURIComponent(id);
  let booking: BookingView;
  let isMentor: boolean;
  let feedback: FeedbackView | null = null;
  try {
    const [me, b] = await Promise.all([serverApi<{ user: UserView }>("/me"), serverApi<{ booking: BookingView }>(`/bookings/${eid}`)]);
    booking = b.booking;
    isMentor = booking.mentor.id === me.user.id;
    if (booking.status === "completed") ({ feedback } = await serverApi<{ feedback: FeedbackView | null }>(`/bookings/${eid}/feedback`));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return <ErrorPanel embedded title="We couldn't load this session" />;
  }
  const completed = booking.status === "completed";
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Link href="/mentorship?tab=sessions" className="text-sm font-semibold text-primary hover:underline">
        ← My sessions
      </Link>
      <section aria-labelledby="sum-h" className="rounded-card border border-border bg-surface p-4">
        <h1 id="sum-h" className="text-2xl font-bold text-text">Session summary</h1>
        <dl className="mt-3 grid grid-cols-[90px_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Mentor</dt>
          <dd className="text-text">{booking.mentor.name}</dd>
          <dt className="text-muted">Time</dt>
          <dd className="text-text">{formatSessionTime(booking.startAt)}</dd>
          <dt className="text-muted">Goal</dt>
          <dd className="break-words text-text">{booking.goal}</dd>
          <dt className="text-muted">Status</dt>
          <dd className="capitalize text-text">{booking.status}</dd>
        </dl>
      </section>
      {completed ? (
        <>
          <FeedbackPanel bookingId={booking.id} feedback={feedback} canAdd={!isMentor} />
          {!isMentor && !booking.reviewed ? <ReviewForm bookingId={booking.id} /> : null}
        </>
      ) : (
        <div className="rounded-card border border-border bg-surface p-4 text-sm">
          <p className="text-text">Feedback and reviews open after the session ends</p>
          <Link href={`/mentorship/room/${booking.id}`} className="mt-2 inline-block font-semibold text-primary hover:underline">
            Go to the session room
          </Link>
        </div>
      )}
    </div>
  );
}
