import Link from "next/link";
import { formatSessionTime, starsLabel } from "@/lib/mentorship-format";
import type { MentorCard as Card } from "@/lib/types";

export function SampleBadge() {
  return <span className="rounded-control border border-border bg-bg px-2 py-0.5 text-xs font-semibold text-muted">Sample profile</span>;
}

export function MentorCard({ mentor }: { mentor: Card }) {
  return (
    <li className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-text">{mentor.name}</h3>
          <p className="text-sm text-muted">{mentor.headline}</p>
        </div>
        {mentor.isSample ? <SampleBadge /> : null}
      </div>
      <p className="text-sm font-semibold text-text">{starsLabel(mentor.ratingAvg, mentor.ratingCount)}</p>
      {mentor.expertiseTags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Expertise tags">
          {mentor.expertiseTags.map((t) => (
            <li key={t} className="rounded-control border border-border px-2 py-0.5 text-xs text-text">
              {t}
            </li>
          ))}
        </ul>
      ) : null}
      {mentor.languages.length > 0 ? <p className="text-xs text-muted">{mentor.languages.join(", ")}</p> : null}
      <p className="text-sm text-text">{mentor.nextSlot ? `Next available ${formatSessionTime(mentor.nextSlot)}` : "No open slots"}</p>
      <Link href={`/mentorship/mentors/${mentor.id}`} className="self-start rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text" aria-label={`View profile of ${mentor.name}`}>
        View profile
      </Link>
    </li>
  );
}
