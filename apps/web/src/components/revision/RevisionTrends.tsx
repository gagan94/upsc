import Link from "next/link";
import { formatDuration, plural } from "@/lib/revision";
import type { RevisionSchedule, RevisionTrends as Trends } from "@/lib/types";

const shortDay = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function Bars({ label, data }: { label: string; data: { date: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div role="img" aria-label={`${label}: ${data.map((d) => `${shortDay(d.date)} ${d.count}`).join(", ")}`} className="flex h-24 items-end gap-0.5">
      {data.map((d) => (
        <div key={d.date} title={`${shortDay(d.date)}: ${d.count}`} className="flex-1 rounded-t bg-primary" style={{ height: `${d.count ? Math.max(6, (d.count / max) * 100) : 2}%`, opacity: d.count ? 1 : 0.2 }} />
      ))}
    </div>
  );
}

/** How revision is going, and what is coming up. Percentages wait until there is enough to say something. */
export function RevisionTrends({ trends, schedule }: { trends: Trends; schedule: RevisionSchedule }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-text">Revision trends</h1>
        <Link href="/revision" className="text-sm font-semibold text-primary">
          Back to Revision
        </Link>
      </div>

      <section aria-label="Upcoming" className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-text">Coming up, next {schedule.days.length} days</h2>
        <p className="text-sm text-muted">{plural(schedule.total, "card")} due. Overdue cards count on today.</p>
        <div className="mt-3">
          <Bars label="Cards due per day" data={schedule.days} />
        </div>
      </section>

      {!trends.enough ? (
        <section className="rounded-card border border-border bg-surface p-6 text-center">
          <h2 className="text-lg font-semibold text-text">Not enough reviews yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Trends show up after {trends.minReviews} reviews, so the numbers mean something. You have done {trends.reviews}.
          </p>
        </section>
      ) : (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Reviews", String(trends.reviews)],
              ["Remembered", `${trends.retention}%`],
              ["Streak", plural(trends.streak, "day")],
              ["Time", formatDuration(trends.timeMs)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-card border border-border bg-surface p-3">
                <p className="text-xs text-muted">{k}</p>
                <p className="text-xl font-bold text-text">{v}</p>
              </div>
            ))}
          </section>
          <section aria-label="Reviews per day" className="rounded-card border border-border bg-surface p-4">
            <h2 className="text-sm font-semibold text-text">Reviews, last {trends.days} days</h2>
            <div className="mt-3">
              <Bars label="Reviews per day" data={trends.byDay} />
            </div>
          </section>
          {trends.hardest.length ? (
            <section aria-labelledby="hard-subjects" className="rounded-card border border-border bg-surface p-4">
              <h2 id="hard-subjects" className="text-sm font-semibold text-text">
                Forgotten most
              </h2>
              <ul className="mt-2 flex flex-col gap-1">
                {trends.hardest.map((h) => (
                  <li key={h.id} className="flex justify-between text-sm text-text">
                    <span>{h.title || "Other"}</span>
                    <span className="text-muted">{h.forgot} times</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
