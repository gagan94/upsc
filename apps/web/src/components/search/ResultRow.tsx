import Link from "next/link";
import { HighlightedSnippet } from "@/components/notes/HighlightedSnippet";
import { TYPE_LABEL } from "@/lib/search-format";
import type { SearchResult } from "@/lib/types";

export function ResultRow({ result }: { result: SearchResult }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-border bg-surface p-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] font-semibold text-muted">
            {TYPE_LABEL[result.type]}
          </span>
          {result.locked ? (
            <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] font-semibold text-muted">
              Locked
            </span>
          ) : null}
          {result.isSample ? (
            <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] font-semibold text-muted">
              Sample
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-base font-semibold text-text">{result.title}</p>
        {result.snippet ? (
          <HighlightedSnippet
            snippet={result.snippet}
            className="mt-1 text-sm text-text"
          />
        ) : null}
        <p className="mt-1 text-xs text-muted">{result.context}</p>
      </div>
      <Link
        href={result.href}
        aria-label={`Open ${result.title}`}
        className="rounded-control border border-border px-3 py-1.5 text-sm font-semibold text-primary hover:bg-bg"
      >
        Open
      </Link>
    </li>
  );
}
