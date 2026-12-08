import { splitSnippet } from "@/lib/notes-views";

/** Renders an API snippet; the `<<`/`>>` markers become <mark>. Text is never interpreted as HTML. */
export function HighlightedSnippet({ snippet, className = "" }: { snippet: string; className?: string }) {
  return (
    <p className={className}>
      {splitSnippet(snippet).map((p, i) =>
        p.mark ? (
          <mark key={i} className="rounded bg-primary/20 px-0.5 text-text">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}
