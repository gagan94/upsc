import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorPanel } from "@/components/ErrorPanel";
import { SampleBadge } from "@/components/mentorship/MentorCard";
import { ProfileBooking } from "@/components/mentorship/ProfileBooking";
import { ReviewList } from "@/components/mentorship/ReviewList";
import { ApiError } from "@/lib/api";
import { starsLabel } from "@/lib/mentorship-format";
import { serverApi } from "@/lib/server-api";
import type { MentorProfileView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function MentorProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let mentor: MentorProfileView;
  try {
    ({ mentor } = await serverApi<{ mentor: MentorProfileView }>(`/mentors/${encodeURIComponent(id)}`));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return <ErrorPanel embedded title="We couldn't load this mentor" />;
  }
  return (
    <div className="flex flex-col gap-6">
      <Link href="/mentorship?tab=mentors" className="text-sm font-semibold text-primary hover:underline">
        ← All mentors
      </Link>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold text-text">{mentor.name}</h1>
          {mentor.isSample ? <SampleBadge /> : null}
        </div>
        <p className="text-sm text-muted">{mentor.headline}</p>
        <p className="text-sm font-semibold text-text">{starsLabel(mentor.ratingAvg, mentor.ratingCount)}</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <section aria-labelledby="about-h" className="rounded-card border border-border bg-surface p-4">
            <h2 id="about-h" className="text-base font-bold text-text">About</h2>
            <p className="mt-2 whitespace-pre-line text-sm text-text">{mentor.bio}</p>
            <dl className="mt-4 grid grid-cols-[120px_1fr] gap-y-2 text-sm">
              <dt className="text-muted">Expertise</dt>
              <dd>
                <ul className="flex flex-wrap gap-1.5">
                  {mentor.expertiseTags.map((t) => (
                    <li key={t} className="rounded-control border border-border px-2 py-0.5 text-xs text-text">{t}</li>
                  ))}
                </ul>
              </dd>
              <dt className="text-muted">Languages</dt>
              <dd className="text-text">{mentor.languages.join(", ")}</dd>
              <dt className="text-muted">Session length</dt>
              <dd className="text-text">{mentor.sessionMinutes} minutes</dd>
            </dl>
          </section>
          <section aria-labelledby="reviews-h" className="flex flex-col gap-3">
            <h2 id="reviews-h" className="text-base font-bold text-text">Reviews</h2>
            <ReviewList reviews={mentor.reviews} />
          </section>
        </div>
        <section aria-labelledby="book-h" className="flex h-fit flex-col gap-3 rounded-card border border-border bg-surface p-4">
          <h2 id="book-h" className="text-base font-bold text-text">Book a session</h2>
          <ProfileBooking mentorId={mentor.id} mentorName={mentor.name} />
        </section>
      </div>
    </div>
  );
}
