import Link from "next/link";
import { dueLabel, formatDuration, plural, RATINGS } from "@/lib/revision";
import type { SessionRecap as Recap } from "@/lib/types";

/** What you did, what was hard, and when cards come back. */
export function SessionRecap({ recap, now }: { recap: Recap; now?: Date }) {
  const ended = recap.session.status === "abandoned" || recap.reviewed === 0;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold text-text">{ended ? "Session ended" : "Nice work"}</h1>
      {recap.reviewed === 0 ? (
        <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">No cards were rated, so nothing changed. They are still waiting for you.</p>
      ) : (
        <section aria-label="Summary" className="rounded-card border border-border bg-surface p-4">
          <p className="text-3xl font-bold text-text">{plural(recap.reviewed, "card")} revised</p>
          <p className="mt-1 text-sm text-muted">
            {formatDuration(recap.timeMs)}
            {recap.nextDueAt ? ` · Next cards come back ${dueLabel(recap.nextDueAt, now).toLowerCase()}` : ""}
          </p>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {RATINGS.map((r) => (
              <li key={r.rating} className="rounded-control border border-border px-3 py-2 text-center">
                <p className="text-lg font-semibold text-text">{recap.ratings[r.rating] ?? 0}</p>
                <p className="text-xs text-muted">{r.label}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {recap.difficult.length ? (
        <section aria-labelledby="rev-hard">
          <h2 id="rev-hard" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
            Needs another look
          </h2>
          <ul className="mt-2 flex flex-col gap-2">
            {recap.difficult.map((c) => (
              <li key={c.id} className="rounded-card border border-border bg-surface p-3">
                <p className="line-clamp-2 text-sm font-semibold text-text">{c.front}</p>
                <p className="mt-1 text-xs text-muted">{[c.subject?.title, dueLabel(c.dueAt, now)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="flex gap-2">
        <Link href="/revision" className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
          Back to Revision
        </Link>
      </div>
    </div>
  );
}
