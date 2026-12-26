"use client";

import { useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import { excerptLine } from "@/lib/notes-views";
import type { SourceExcerpt } from "@/lib/types";

interface CheckResult {
  source: SourceExcerpt;
  current: { text: string | null };
}

/**
 * Checks a saved excerpt against the live lesson. Up to date: says so. Changed: shows both texts and lets the user
 * update to the lesson's current text or keep their own words. Unavailable: the lesson is gone; keep the words.
 */
export function SourceStatusDialog({
  noteId,
  source,
  onClose,
  onResolved,
}: {
  noteId: string;
  source: SourceExcerpt | null;
  onClose: () => void;
  /** Called with the updated excerpt after Update or Keep (or a check that moved the anchor). */
  onResolved: (source: SourceExcerpt) => void;
}) {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [state, setState] = useState<"checking" | "ready" | "error">("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = source?.id ?? null;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const resolvedRef = useRef(onResolved);
  resolvedRef.current = onResolved;

  useEffect(() => {
    if (!id) return;
    let live = true;
    setResult(null);
    setError(null);
    setState("checking");
    apiFetch<CheckResult>(`/notes/${encodeURIComponent(noteId)}/sources/${encodeURIComponent(id)}/check`, { method: "POST" })
      .then((r) => {
        if (!live) return;
        setResult(r);
        setState("ready");
        // The check may have moved the anchor or changed the status: keep the note page in step.
        if (sourceRef.current && r.source.status !== sourceRef.current.status) resolvedRef.current(r.source);
      })
      .catch(() => {
        if (live) setState("error");
      });
    return () => {
      live = false;
    };
  }, [noteId, id]);

  const resolve = async (action: "update" | "keep") => {
    if (!id || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { source: next } = await apiFetch<{ source: SourceExcerpt }>(`/notes/${encodeURIComponent(noteId)}/sources/${encodeURIComponent(id)}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      onResolved(next);
      onClose();
    } catch {
      setError("We couldn't update this saved text. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const current = result?.source ?? source;
  const status = result?.source.status;
  return (
    <Modal open={!!source} onClose={onClose} title="Saved text from a lesson">
      {source && current ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted">{excerptLine(current)}</p>
          {state === "checking" ? <p role="status" className="text-sm text-muted">Checking the lesson…</p> : null}
          {state === "error" ? <Banner tone="error">We couldn&apos;t check the lesson right now. Please try again.</Banner> : null}
          {state === "ready" && status === "ok" ? (
            <>
              <Banner tone="success">This text matches the lesson.</Banner>
              <blockquote className="whitespace-pre-line border-l-4 border-primary/40 pl-3 text-sm text-text">{current.quote}</blockquote>
            </>
          ) : null}
          {state === "ready" && status === "changed" ? (
            <>
              <Banner tone="warning">The lesson was edited, so your saved text no longer matches it.</Banner>
              <div>
                <p className="text-sm font-semibold text-text">Your saved text</p>
                <blockquote className="whitespace-pre-line border-l-4 border-border pl-3 text-sm text-text">{current.quote}</blockquote>
              </div>
              {result?.current.text ? (
                <div>
                  <p className="text-sm font-semibold text-text">In the lesson now</p>
                  <blockquote className="whitespace-pre-line border-l-4 border-primary/40 pl-3 text-sm text-text">{result.current.text}</blockquote>
                </div>
              ) : null}
            </>
          ) : null}
          {state === "ready" && status === "unavailable" ? (
            <>
              <Banner tone="warning">This lesson is no longer available. Your saved text stays in your note.</Banner>
              <blockquote className="whitespace-pre-line border-l-4 border-border pl-3 text-sm text-text">{current.quote}</blockquote>
            </>
          ) : null}
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {status === "ok" || state !== "ready" ? "Close" : "Decide later"}
            </Button>
            {state === "ready" && status === "changed" ? (
              <>
                <Button variant="secondary" loading={busy} onClick={() => void resolve("keep")}>
                  Keep my text
                </Button>
                <Button loading={busy} onClick={() => void resolve("update")}>
                  Update to the lesson&apos;s text
                </Button>
              </>
            ) : null}
            {state === "ready" && status === "unavailable" ? (
              <Button loading={busy} onClick={() => void resolve("keep")}>
                Keep my text
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
