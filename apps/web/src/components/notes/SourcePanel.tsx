"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { formatArticleDate, sourceLabel } from "@/lib/affairs-format";
import type { NoteSource } from "@/lib/types";

/** Read-only list of the sources a note was saved from. Quotes are immutable; text is rendered as text. */
export function SourcePanel({ noteId, sources: initial }: { noteId: string; sources: NoteSource[] }) {
  const [sources, setSources] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (sources.length === 0) return null;

  async function keep(s: NoteSource) {
    if (busy) return;
    setBusy(s.id);
    setError(null);
    try {
      await apiFetch(`/notes/${noteId}/sources/${s.id}/keep`, { method: "POST" });
      setSources((cur) => cur.map((x) => (x.id === s.id ? { ...x, status: "ok" } : x)));
    } catch {
      setError("We couldn't update this source. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="note-sources" className="rounded-card border border-border bg-surface p-4">
      <h2 id="note-sources" className="text-base font-bold text-text">Sources</h2>
      {error ? <Banner tone="error" className="mt-2">{error}</Banner> : null}
      <ul className="mt-2 flex flex-col gap-3">
        {sources.map((s) => (
          <li key={s.id} className="text-sm text-text">
            <p className="font-semibold">
              {s.snapshot.title}
              <span className="font-normal text-muted"> · {sourceLabel(s.snapshot.source)} · {formatArticleDate(s.snapshot.publishedAt)}</span>
              {s.snapshot.isSample ? <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted">Sample article</span> : null}
            </p>
            {s.quote ? <blockquote className="mt-1 border-l-4 border-border pl-3 italic text-muted">{s.quote}</blockquote> : null}
            {s.status === "changed" ? (
              <div className="mt-2 rounded-control border border-border bg-bg p-2">
                <p className="font-semibold">Source changed</p>
                <p className="text-muted">The article was updated after you saved this. Your original quote is kept above.</p>
                <Button size="sm" variant="secondary" className="mt-1" loading={busy === s.id} onClick={() => keep(s)}>Keep</Button>
              </div>
            ) : null}
            {s.status === "unavailable" ? <p className="mt-2 font-semibold text-muted">Source unavailable — your excerpt is kept</p> : null}
            {s.status !== "unavailable" ? (
              <Link href={`/current-affairs/${s.sourceId}`} className="mt-1 inline-block font-semibold text-primary underline">Open article</Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
