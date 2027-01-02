import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProgressBar } from "@/components/home/ProgressBar";
import { RecapActions } from "@/components/learn/RecapActions";
import { ReviseLessonButton } from "@/components/learn/ReviseLessonButton";
import { ApiError } from "@/lib/api";
import { plural } from "@/lib/revision";
import { serverApi } from "@/lib/server-api";
import type { ModuleRecap } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ModuleRecapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let data: ModuleRecap | null = null;
  try {
    data = await serverApi<ModuleRecap>(`/learn/modules/${encodeURIComponent(id)}/recap`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect("/login");
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (!(e instanceof ApiError)) throw e;
  }
  if (!data) {
    return (
      <div role="alert" className="rounded-card border border-danger-border bg-danger-bg p-4">
        <p className="text-sm text-danger">We couldn&apos;t load this recap. Please try again.</p>
        <Link href={`/learn/modules/${id}`} className="mt-3 inline-block rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
          Try again
        </Link>
      </div>
    );
  }
  const { module, subject, lessons, completed, total, revision, nextModule } = data;
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/learn" className="hover:underline">
          Learn
        </Link>
        {" › "}
        <Link href={`/learn/${subject.slug}`} className="hover:underline">
          {subject.title}
        </Link>
      </nav>
      <h1 className="text-2xl font-bold text-text">{module.title}: recap</h1>
      <section aria-labelledby="recap-learning" className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
        <h2 id="recap-learning" className="text-sm font-semibold text-text">
          Learning
        </h2>
        <ProgressBar percent={total ? Math.round((100 * completed) / total) : 0} label="Module progress" />
        <p className="text-sm text-muted">
          {completed} of {plural(total, "lesson")} done
        </p>
      </section>
      <section aria-labelledby="recap-revision" className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
        <h2 id="recap-revision" className="text-sm font-semibold text-text">
          Revision due
        </h2>
        <p className="text-sm text-muted">
          {revision.cards === 0 ? "No revision cards from these lessons yet." : `${plural(revision.due, "card")} due now · ${plural(revision.cards, "card")} in total`}
        </p>
        <p className="text-xs text-muted">Finishing a lesson and remembering it are tracked separately.</p>
      </section>
      <ul className="divide-y divide-border rounded-card border border-border bg-surface">
        {lessons.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <Link href={`/learn/lessons/${l.id}`} className="font-semibold text-primary hover:underline">
              {l.title}
            </Link>
            <span className="flex items-center gap-3 text-muted">
              {l.due > 0 ? <ReviseLessonButton lessonId={l.id} title={l.title} due={l.due} /> : null}
              {l.status === "completed" ? "✓ Done" : l.status === "in_progress" ? `${l.pct}% read` : "Not started"}
            </span>
          </li>
        ))}
      </ul>
      <RecapActions lessons={lessons} syllabusNodeId={subject.syllabusNodeId} />
      {nextModule ? (
        <Link href={`/learn/lessons/${nextModule.firstLessonId}`} className="text-sm font-semibold text-primary">
          Next module: {nextModule.title} →
        </Link>
      ) : null}
    </div>
  );
}
