import Link from "next/link";
import { AddToRevisionButton } from "@/components/revision/AddToRevisionButton";
import { excerptLine } from "@/lib/notes-views";
import type { SourceExcerpt } from "@/lib/types";

const STATUS_TEXT = { ok: null, changed: "Source changed", unavailable: "Source unavailable" } as const;

/** A passage saved from a lesson. The quote is shown as inert text; where it came from sits underneath. */
export function SourceExcerptCard({
  excerpt,
  highlighted,
  onReview,
  onRemove,
}: {
  excerpt: SourceExcerpt;
  highlighted?: boolean;
  onReview?: () => void;
  onRemove?: () => void;
}) {
  const badge = STATUS_TEXT[excerpt.status];
  return (
    <figure
      data-testid="source-excerpt"
      data-highlighted={highlighted || undefined}
      className={`my-2 flex flex-col gap-2 rounded-card border bg-bg p-3 ${highlighted ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
    >
      <blockquote className="whitespace-pre-line border-l-4 border-primary/40 pl-3 text-sm text-text">{excerpt.quote}</blockquote>
      <figcaption className="text-xs text-muted">{excerptLine(excerpt)}</figcaption>
      <div className="flex flex-wrap items-center gap-2">
        {badge ? (
          <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-text">{badge}</span>
        ) : null}
        <Link href={`/learn/lessons/${excerpt.sourceId}?block=${excerpt.anchor.blockId}`} className="text-xs font-semibold text-primary">
          Open in lesson
        </Link>
        {onReview ? (
          <button type="button" onClick={onReview} className="text-xs font-semibold text-primary">
            {badge ? "Review" : "Check source"}
          </button>
        ) : null}
        {onRemove ? <AddToRevisionButton choices={[{ label: "This passage", source: { type: "note_source", id: excerpt.id } }]} /> : null}
        {onRemove ? (
          <button type="button" onClick={onRemove} className="text-xs font-semibold text-muted hover:text-danger">
            Remove
          </button>
        ) : null}
      </div>
    </figure>
  );
}
