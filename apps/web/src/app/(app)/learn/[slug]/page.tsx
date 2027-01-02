import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SubjectOutline } from "@/components/learn/SubjectOutline";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { SubjectDetail } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function SubjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let data: SubjectDetail | null = null;
  try {
    data = await serverApi<SubjectDetail>(`/learn/subjects/${encodeURIComponent(slug)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect("/login");
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (!(e instanceof ApiError)) throw e;
  }
  if (!data) {
    return (
      <div role="alert" className="rounded-card border border-danger-border bg-danger-bg p-4">
        <p className="text-sm text-danger">We couldn&apos;t load this subject. Please try again.</p>
        <Link href={`/learn/${slug}`} className="mt-3 inline-block rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
          Try again
        </Link>
      </div>
    );
  }
  const { subject, modules } = data;
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/learn" className="hover:underline">
          Learn
        </Link>
        {" › "}
        {subject.title}
      </nav>
      <div>
        <h1 className="text-2xl font-bold text-text">{subject.title}</h1>
        {subject.description ? <p className="mt-1 text-sm text-muted">{subject.description}</p> : null}
        {subject.locked ? <p className="mt-2 text-sm text-muted">This subject is part of a paid plan, so its lessons are locked on your plan.</p> : null}
      </div>
      {modules.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-6 text-center">
          <p className="font-semibold text-text">No lessons yet</p>
        </div>
      ) : (
        <SubjectOutline data={data} />
      )}
    </div>
  );
}
