import Link from "next/link";
import { Button } from "@/components/ui/Button";

export function EmptySearch({
  query,
  suggestions,
  onSuggestion,
  onAskAi,
}: {
  query: string;
  suggestions: string[];
  onSuggestion: (s: string) => void;
  onAskAi: (q: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-6">
      <h2 className="text-lg font-bold text-text">No results for “{query}”</h2>
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>Check the spelling.</li>
        <li>Try broader terms, or fewer words.</li>
      </ul>
      {suggestions.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Suggestions"
          role="group"
        >
          <span className="text-sm text-muted">Try:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSuggestion(s)}
              className="rounded-full border border-border px-3 py-1 text-sm text-primary hover:bg-bg"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Link
          href="/learn"
          className="rounded-control border border-border px-4 py-2 text-sm font-semibold text-text hover:bg-bg"
        >
          Browse syllabus
        </Link>
        <Button onClick={() => onAskAi(query)}>Ask AI about “{query}”</Button>
      </div>
    </div>
  );
}
