import type { MentorReviewView } from "@/lib/types";

const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

export function ReviewList({ reviews }: { reviews: MentorReviewView[] }) {
  if (reviews.length === 0) return <p className="text-sm text-muted">No reviews yet.</p>;
  return (
    <ul className="flex flex-col gap-3" aria-label="Reviews">
      {reviews.map((r, i) => (
        <li key={i} className="rounded-card border border-border bg-surface p-4">
          <p className="text-sm font-semibold text-primary" role="img" aria-label={`${r.stars} out of 5 stars`}>
            {"★".repeat(r.stars)}
            <span className="text-muted">{"★".repeat(Math.max(0, 5 - r.stars))}</span>
          </p>
          <p className="mt-1 text-sm text-text">{r.body}</p>
          <p className="mt-1 text-xs text-muted">
            {r.studentFirstName} · {dateFmt.format(new Date(r.createdAt))}
          </p>
        </li>
      ))}
    </ul>
  );
}
