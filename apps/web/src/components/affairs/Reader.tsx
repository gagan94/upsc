"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BlockRenderer } from "@/components/blocks/BlockRenderer";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { selectionToAnchor, type SelectionAnchor } from "@/lib/selection-anchor";
import type { ArticleDetail, ArticleRelated, Highlight } from "@/lib/types";
import { ExamRelevance } from "./ExamRelevance";
import { MoreMenu } from "./MoreMenu";
import { ReaderHeader } from "./ReaderHeader";
import { RelatedLearning } from "./RelatedLearning";
import { SavePassageModal, type PassageDraft } from "./SavePassageModal";
import { SelectionToolbar } from "./SelectionToolbar";
import { useReadTracking } from "./useReadTracking";

interface Notice {
  text: string;
  href?: string;
  linkLabel?: string;
  undo?: () => void;
}

export function Reader({ article, related }: { article: ArticleDetail; related: ArticleRelated | null }) {
  const a = article;
  const bodyRef = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState(Boolean(a.state.readAt));
  const [bookmarked, setBookmarked] = useState(Boolean(a.state.bookmarkedAt));
  const [highlights, setHighlights] = useState<Highlight[]>(a.state.highlights);
  const [anchor, setAnchor] = useState<SelectionAnchor | null>(null);
  const [draft, setDraft] = useState<PassageDraft | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showBody = !a.retracted && a.bodyAvailable && !!a.blocks;
  useReadTracking({ articleId: a.id, readMinutes: a.readMinutes, alreadyRead: read, enabled: showBody, onRead: () => setRead(true) });

  useEffect(() => {
    if (!showBody) return;
    const onChange = () => {
      const root = bodyRef.current;
      if (root) setAnchor(selectionToAnchor(window.getSelection(), root));
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [showBody]);

  const run = useCallback(async (fn: () => Promise<void>, failure: string) => {
    setError(null);
    try {
      await fn();
    } catch {
      setError(failure);
    }
  }, []);

  const toggleRead = () =>
    run(async () => {
      await apiFetch(`/affairs/articles/${a.id}/${read ? "unread" : "read"}`, { method: "POST" });
      setRead(!read);
    }, "We couldn't update the read state.");
  const toggleBookmark = () =>
    run(async () => {
      await apiFetch(`/affairs/articles/${a.id}/${bookmarked ? "unbookmark" : "bookmark"}`, { method: "POST" });
      setBookmarked(!bookmarked);
    }, "We couldn't update your bookmark.");

  const openSave = () => {
    if (!anchor) return setNotice({ text: "Select text in the article first." });
    setDraft({ mode: "passage", anchor: { blockId: anchor.blockId, start: anchor.start, end: anchor.end }, quote: anchor.quote });
  };
  const highlight = () => {
    if (!anchor) return setNotice({ text: "Select text in the article first." });
    const sel = anchor;
    void run(async () => {
      const r = await apiFetch<{ highlight: Highlight }>(`/affairs/articles/${a.id}/highlights`, {
        method: "POST",
        body: JSON.stringify({ blockId: sel.blockId, start: sel.start, end: sel.end, quote: sel.quote }),
      });
      setHighlights((cur) => (cur.some((h) => h.id === r.highlight.id) ? cur : [...cur, r.highlight]));
      window.getSelection()?.removeAllRanges();
      setNotice({
        text: "Highlight added",
        undo: () =>
          void run(async () => {
            await apiFetch(`/affairs/articles/${a.id}/highlights/${r.highlight.id}`, { method: "DELETE" });
            setHighlights((cur) => cur.filter((h) => h.id !== r.highlight.id));
            setNotice(null);
          }, "We couldn't undo the highlight."),
      });
    }, "We couldn't save the highlight.");
  };

  const retractedView = a.retracted;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href="/current-affairs" className="text-sm font-semibold text-primary underline">← Current Affairs</Link>
      <ReaderHeader a={a} />
      {retractedView ? (
        <Banner tone="warning">
          This article was withdrawn by the source.
          {a.retractReason ? ` ${a.retractReason}` : ""}
          <Button variant="secondary" size="sm" className="ml-3" onClick={toggleBookmark}>Remove from saved</Button>
        </Banner>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setDraft({ mode: "reference" })}>Add to Notes</Button>
          {showBody ? <Button variant="secondary" onClick={openSave}>Save selection</Button> : null}
          <Button variant="secondary" disabled title="Coming with Ask AI">Explain with AI</Button>
          <Button variant="secondary" aria-pressed={read} onClick={toggleRead}>{read ? "Mark as unread" : "Mark as read"}</Button>
          <Button variant="secondary" aria-pressed={bookmarked} onClick={toggleBookmark}>{bookmarked ? "Bookmarked" : "Bookmark"}</Button>
          <MoreMenu articleId={a.id} onNotice={(text) => setNotice({ text })} />
        </div>
      )}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {notice ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface px-4 py-2 text-sm text-text">
          <span>{notice.text}</span>
          {notice.href ? <Link href={notice.href} className="font-semibold text-primary underline">{notice.linkLabel ?? "Open"}</Link> : null}
          {notice.undo ? <button type="button" onClick={notice.undo} className="font-semibold text-primary underline">Undo</button> : null}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="ml-auto text-muted">×</button>
        </div>
      ) : null}

      {retractedView ? null : (
        <>
          <section aria-labelledby="overview" className="rounded-card border border-border bg-surface p-4">
            <h2 id="overview" className="text-lg font-bold text-text">Overview</h2>
            <p className="mt-1 text-text">{a.analysis.overview || a.brief}</p>
          </section>

          <section aria-labelledby="analysis">
            <h2 id="analysis" className="mb-2 text-lg font-bold text-text">Read the analysis</h2>
            {showBody ? (
              <div ref={bodyRef}>
                <BlockRenderer blocks={a.blocks!} highlights={highlights} />
              </div>
            ) : (
              <div className="rounded-card border border-border bg-surface p-4 text-text">
                <p>{a.brief}</p>
                <p className="mt-2 text-sm text-muted">The full text isn&apos;t available here. Read it at the publisher.</p>
              </div>
            )}
          </section>
          {anchor && showBody ? <SelectionToolbar quote={anchor.quote} clipped={anchor.clipped} onSave={openSave} onHighlight={highlight} /> : null}

          <section aria-labelledby="upsc-connection" className="rounded-card border border-border bg-surface p-4">
            <h2 id="upsc-connection" className="text-lg font-bold text-text">UPSC connection</h2>
            <div className="mt-2 grid gap-3 text-sm text-text sm:grid-cols-2">
              <div>
                <h3 className="font-semibold">Prelims points</h3>
                {a.analysis.prelimsPoints.length ? <ul className="list-disc pl-5">{a.analysis.prelimsPoints.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="text-muted">None for this article.</p>}
              </div>
              <div>
                <h3 className="font-semibold">Mains angles</h3>
                {a.analysis.mainsAngles.length ? <ul className="list-disc pl-5">{a.analysis.mainsAngles.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="text-muted">None for this article.</p>}
              </div>
            </div>
          </section>
          <ExamRelevance syllabus={a.syllabus} />
          <RelatedLearning related={related} />
          {a.url ? (
            <a href={a.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">Open publisher source</a>
          ) : null}
          <nav aria-label="More articles" className="flex justify-between gap-4 text-sm">
            {a.prev ? <Link href={`/current-affairs/${a.prev.id}`} className="font-semibold text-primary underline">← {a.prev.title}</Link> : <span />}
            {a.next ? <Link href={`/current-affairs/${a.next.id}`} className="font-semibold text-primary underline">{a.next.title} →</Link> : <span />}
          </nav>
        </>
      )}

      {draft ? (
        <SavePassageModal
          open
          onClose={() => setDraft(null)}
          articleId={a.id}
          draft={draft}
          suggestedNodeIds={a.syllabus.map((s) => s.nodeId).concat(a.subjects.map((s) => s.id))}
          onSaved={({ noteId, duplicate }) => setNotice({ text: duplicate ? "Already saved" : "Note saved", href: `/notes/${noteId}`, linkLabel: duplicate ? "Open note" : "Open" })}
        />
      ) : null}
    </div>
  );
}
