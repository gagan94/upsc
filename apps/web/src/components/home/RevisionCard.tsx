import Link from "next/link";
import { plural } from "@/lib/revision";
import { sampleRevision } from "@/lib/sample-data";
import type { RevisionOverview } from "@/lib/types";
import { HomeCard } from "./HomeCard";

/** Today's revision at a glance. Falls back to the sample text when Revision isn't available for this account. */
export function RevisionCard({ overview }: { overview?: RevisionOverview | null }) {
  if (!overview) {
    return (
      <HomeCard id="revision-heading" title="Revision and feedback">
        <p className="text-sm">{sampleRevision.flashcards}</p>
        <p className="mt-2 text-sm text-muted">{sampleRevision.feedback}</p>
      </HomeCard>
    );
  }
  const { today, scheduled, resume } = overview;
  return (
    <HomeCard id="revision-heading" title="Revision">
      {scheduled.total === 0 ? (
        <>
          <p className="text-sm">No revision cards yet.</p>
          <p className="mt-1 text-sm text-muted">Turn a note into cards to start remembering what you study.</p>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-text">{today.toReview ? `${plural(today.toReview, "card")} to review today` : "All caught up today"}</p>
          <p className="mt-1 text-sm text-muted">
            {today.overdue ? `${today.overdue} overdue · ` : ""}
            {today.doneToday} done today
          </p>
        </>
      )}
      <Link href={resume ? `/revision/session/${resume.id}` : "/revision"} className="mt-3 inline-block text-sm font-semibold text-primary">
        {resume ? "Continue session" : today.toReview ? "Start revising" : "Open Revision"}
      </Link>
    </HomeCard>
  );
}
