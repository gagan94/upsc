import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LessonReader } from "@/components/learn/LessonReader";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { LessonDetail } from "@/lib/types";

export const dynamic = "force-dynamic";

const num = (v: string | undefined) => (v !== undefined && /^\d{1,5}$/.test(v) ? Number(v) : undefined);

export default async function LessonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ section?: string; block?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  let lesson: LessonDetail | null = null;
  let locked = false;
  try {
    ({ lesson } = await serverApi<{ lesson: LessonDetail }>(`/learn/lessons/${encodeURIComponent(id)}`));
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect("/login");
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    if (e instanceof ApiError && e.status === 402) locked = true;
    else if (!(e instanceof ApiError)) throw e;
  }
  if (locked) {
    return (
      <div className="rounded-card border border-border bg-surface p-6 text-center">
        <p className="font-semibold text-text">This lesson is not part of your plan</p>
        <Link href="/learn" className="mt-3 inline-block text-sm font-semibold text-primary">
          Back to Learn
        </Link>
      </div>
    );
  }
  if (!lesson) {
    return (
      <div role="alert" className="rounded-card border border-danger-border bg-danger-bg p-4">
        <p className="text-sm text-danger">We couldn&apos;t load this lesson. Please try again.</p>
        <Link href={`/learn/lessons/${id}`} className="mt-3 inline-block rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
          Try again
        </Link>
      </div>
    );
  }
  return <LessonReader key={lesson.id} lesson={lesson} focusSection={num(sp.section)} focusBlock={num(sp.block)} />;
}
