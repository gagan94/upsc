"use client";

import Link from "next/link";
import { formatArticleDate, readTimeLabel } from "@/lib/affairs-format";
import type { ArticleCard as Card } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { ExamChips } from "./ExamChips";
import { SampleBadge } from "./SampleBadge";
import { SourceBadge } from "./SourceBadge";

export function ArticleCard({
  article,
  onToggleBookmark,
  onPreview,
  previewing = false,
}: {
  article: Card;
  onToggleBookmark: (a: Card) => void;
  onPreview?: (a: Card) => void;
  previewing?: boolean;
}) {
  const a = article;
  return (
    <article aria-label={a.title} className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SourceBadge source={a.source} />
        <span className="text-xs text-muted">{formatArticleDate(a.publishedAt)}, IST</span>
        <ExamChips gsPapers={a.gsPapers} examUse={a.examUse} />
        {a.isSample ? <SampleBadge /> : null}
        {a.mappingPending ? <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted">Mapping pending</span> : null}
        <span className="ml-auto text-xs font-semibold text-muted">{a.read ? "Read" : "Unread"}</span>
      </div>
      <h3 className="mt-2 text-lg font-bold text-text">{a.retracted ? a.title : <Link href={`/current-affairs/${a.id}`} className="hover:underline">{a.title}</Link>}</h3>
      {a.subjects.length ? <p className="text-xs text-muted">{a.subjects.map((s) => s.title).join(" · ")} · {readTimeLabel(a.readMinutes)}</p> : <p className="text-xs text-muted">{readTimeLabel(a.readMinutes)}</p>}
      {a.retracted ? (
        <p role="status" className="mt-2 rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">This article was withdrawn by the source.</p>
      ) : (
        <p className="mt-2 text-sm text-text">{a.brief}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {a.retracted ? null : (
          <Link href={`/current-affairs/${a.id}`} className="rounded-control bg-primary px-3 py-1.5 text-sm font-semibold text-primary-text">
            Read<span className="sr-only"> {a.title}</span>
          </Link>
        )}
        {a.retracted || !onPreview ? null : (
          <Button variant="secondary" size="sm" aria-pressed={previewing} onClick={() => onPreview(a)}>
            Preview<span className="sr-only"> {a.title}</span>
          </Button>
        )}
        <Button variant="ghost" size="sm" aria-pressed={a.bookmarked} onClick={() => onToggleBookmark(a)}>
          {a.bookmarked ? "Saved" : "Save"}
          <span className="sr-only"> {a.bookmarked ? "— remove bookmark for" : "— bookmark"} {a.title}</span>
        </Button>
      </div>
    </article>
  );
}
