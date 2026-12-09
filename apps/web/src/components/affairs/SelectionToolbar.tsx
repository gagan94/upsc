"use client";

import { Button } from "@/components/ui/Button";

/** Sticky action bar for the current in-article selection (also reachable by keyboard via "Save selection"). */
export function SelectionToolbar({ quote, clipped, onSave, onHighlight }: { quote: string; clipped: boolean; onSave: () => void; onHighlight: () => void }) {
  const short = quote.length > 80 ? `${quote.slice(0, 80)}…` : quote;
  return (
    <div role="toolbar" aria-label="Selection actions" className="sticky bottom-4 z-10 mx-auto flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-card border border-border bg-surface p-3 shadow-lg">
      <p className="min-w-0 flex-1 truncate text-sm text-muted">“{short}”{clipped ? " (first paragraph only)" : ""}</p>
      <Button size="sm" onClick={onSave}>Save passage</Button>
      <Button size="sm" variant="secondary" onClick={onHighlight}>Highlight</Button>
      <Button size="sm" variant="secondary" disabled title="Coming with Ask AI">Explain</Button>
    </div>
  );
}
