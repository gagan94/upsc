import { formatArticleDate, gsLabel, readTimeLabel, sourceLabel } from "@/lib/affairs-format";
import type { ArticleDetail } from "@/lib/types";
import { SampleBadge } from "./SampleBadge";

export function verificationLine(a: Pick<ArticleDetail, "isSample" | "source" | "verificationStatus">): string {
  if (a.isSample) return `Sample article — illustrative text, not published by ${sourceLabel(a.source)}`;
  if (a.verificationStatus === "verified") return "Verified";
  return "Publication source shown; article-level verification pending";
}

export function ReaderHeader({ a }: { a: ArticleDetail }) {
  return (
    <header className="flex flex-col gap-1">
      <p className="text-sm text-muted">
        {sourceLabel(a.source)} · {formatArticleDate(a.publishedAt)}, IST · {a.gsPapers.map(gsLabel).join(", ")}
        {a.subjects.length ? ` · ${a.subjects.map((s) => s.title).join(", ")}` : ""} · {readTimeLabel(a.readMinutes)}
      </p>
      <h1 className="text-2xl font-bold text-text">{a.title}</h1>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {a.isSample ? <SampleBadge /> : null}
        {verificationLine(a)}
      </p>
    </header>
  );
}
