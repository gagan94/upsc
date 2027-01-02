import Link from "next/link";
import { ProgressBar } from "@/components/home/ProgressBar";
import type { SubjectProgress, SubjectSummary } from "@/lib/types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function SubjectCard({ subject, progress }: { subject: SubjectSummary; progress?: SubjectProgress }) {
  return (
    <article className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <span className="w-fit rounded-control bg-bg px-2 py-0.5 text-[11px] font-semibold text-primary">
        {subject.gsPaper}
      </span>
      <h2 className="text-lg font-bold text-text">
        <Link href={`/learn/${subject.slug}`} className="hover:underline">
          {subject.title}
        </Link>
      </h2>
      <p className="text-sm text-muted">
        {plural(subject.moduleCount, "module")} · {plural(subject.lessonCount, "lesson")}
      </p>
      {progress && progress.total > 0 ? (
        <div className="flex flex-col gap-1">
          <ProgressBar percent={Math.round((100 * progress.completed) / progress.total)} label={`${subject.title} progress`} />
          <p className="text-xs text-muted">
            {progress.completed} of {plural(progress.total, "lesson")} done
          </p>
        </div>
      ) : null}
    </article>
  );
}
