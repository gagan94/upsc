import Link from "next/link";
import { ProgressBar } from "@/components/home/ProgressBar";
import { plural } from "@/lib/revision";
import type { SubjectDetail } from "@/lib/types";

type Module = SubjectDetail["modules"][number];

const doneIn = (m: Module) => m.lessons.filter((l) => l.status === "completed").length;
const percent = (done: number, total: number) => (total ? Math.round((100 * done) / total) : 0);

/** A subject's modules and lessons: what is done, where to go next, and a list to jump between modules. */
export function SubjectOutline({ data }: { data: SubjectDetail }) {
  const { subject, modules } = data;
  const lessons = modules.flatMap((m) => m.lessons);
  const done = modules.reduce((n, m) => n + doneIn(m), 0);
  const current = lessons.find((l) => l.status === "in_progress");
  const next = current ?? lessons.find((l) => l.status !== "completed");
  return (
    <div className="flex flex-col gap-4">
      {subject.locked ? null : (
        <section aria-label="Subject progress" className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
          <ProgressBar percent={percent(done, lessons.length)} label={`${subject.title} progress`} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {done} of {plural(lessons.length, "lesson")} done
            </p>
            {next ? (
              <Link href={`/learn/lessons/${next.id}`} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
                {current ? "Resume" : "Start"}: {next.title}
              </Link>
            ) : null}
          </div>
        </section>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {modules.map((m) => (
            <section key={m.id} id={`module-${m.id}`} aria-labelledby={`m-${m.id}`} className="scroll-mt-20 rounded-card border border-border bg-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`m-${m.id}`} className="text-lg font-bold text-text">
                  {m.title}
                </h2>
                {subject.locked ? null : (
                  <Link href={`/learn/modules/${m.id}`} className="text-xs font-semibold text-primary hover:underline">
                    Module recap
                  </Link>
                )}
              </div>
              {m.summary ? <p className="mt-1 text-sm text-muted">{m.summary}</p> : null}
              {subject.locked ? null : (
                <div className="mt-2">
                  <ProgressBar percent={percent(doneIn(m), m.lessons.length)} label={`${m.title} progress`} />
                </div>
              )}
              <ul className="mt-2 divide-y divide-border">
                {m.lessons.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      {subject.locked ? (
                        <span className="text-sm text-muted">{l.title}</span>
                      ) : (
                        <Link href={`/learn/lessons/${l.id}`} className="text-sm font-semibold text-primary hover:underline">
                          {l.title}
                        </Link>
                      )}
                      {l.estMinutes ? <span className="ml-2 text-xs text-muted">{l.estMinutes} min</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {subject.locked ? "Locked" : l.status === "completed" ? "✓ Done" : l.status === "in_progress" ? `${l.pct}% read` : "Not started"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <nav aria-label="All modules" className="order-first rounded-card border border-border bg-surface p-4 lg:sticky lg:top-20 lg:order-none">
          <p className="text-sm font-semibold text-text">All modules</p>
          <ul className="mt-2 flex flex-col gap-2">
            {modules.map((m) => (
              <li key={m.id}>
                <a href={`#module-${m.id}`} className="block rounded-control border border-border px-3 py-2 hover:bg-bg">
                  <span className="block text-sm font-semibold text-text">{m.title}</span>
                  <span className="block text-xs text-muted">{subject.locked ? plural(m.lessons.length, "lesson") : `${doneIn(m)} of ${m.lessons.length} done`}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
