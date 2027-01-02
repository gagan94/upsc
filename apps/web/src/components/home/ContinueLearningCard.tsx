import Link from "next/link";
import type { LearnProgress } from "@/lib/types";
import { HomeCard } from "./HomeCard";
import { ProgressBar } from "./ProgressBar";

export function ContinueLearningCard({ next }: { next: LearnProgress["continue"] }) {
  return (
    <HomeCard id="continue-heading" title="Continue learning" className="md:col-span-2">
      {next ? (
        <div className="flex flex-col gap-2 rounded-control border border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{next.title}</span>
            <span className="text-[11px] font-semibold text-primary">{next.subject}</span>
          </div>
          <ProgressBar percent={next.pct} label={`${next.title} progress`} />
          <div className="flex justify-between text-[11px] text-muted">
            <span>{next.pct}%</span>
            <Link href={`/learn/lessons/${next.lessonId}?section=${next.section}`} className="font-semibold text-primary">
              Resume
            </Link>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">
          Nothing part-read.{" "}
          <Link href="/learn" className="font-semibold text-primary">
            Choose a lesson
          </Link>
        </p>
      )}
    </HomeCard>
  );
}
