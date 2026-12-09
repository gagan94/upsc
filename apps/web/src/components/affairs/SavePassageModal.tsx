"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { ApiError, apiFetch } from "@/lib/api";
import type { NoteCard, Notebook } from "@/lib/types";

export interface PassageDraft {
  mode: "passage" | "reference";
  anchor?: { blockId: string; start: number; end: number };
  quote?: string;
}

const NEW = "new";

function message(e: unknown): { text: string; fallback: boolean } {
  if (e instanceof ApiError) {
    if (e.code === "quote_not_in_source") return { text: "The selected text no longer matches the article. Select it again, or save the full reference instead.", fallback: true };
    if (e.code === "excerpt_not_allowed") return { text: "This article can't be excerpted. You can save a reference to it instead.", fallback: true };
    if (e.code === "excerpt_limit") return { text: "A note can quote at most 1,000 words. Pick a shorter passage or another note.", fallback: false };
    if (e.status === 402) return { text: "Notes aren't included in your plan.", fallback: false };
    if (e.code === "source_unavailable") return { text: "This article was withdrawn by the source.", fallback: false };
  }
  return { text: "We couldn't save this. Please try again.", fallback: false };
}

/** Choose "New note" or a recent note, a notebook and tags, then `POST /notes/from-source`. */
export function SavePassageModal({
  open,
  onClose,
  articleId,
  draft,
  suggestedNodeIds,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  articleId: string;
  draft: PassageDraft;
  suggestedNodeIds: string[];
  onSaved: (r: { noteId: string; duplicate: boolean }) => void;
}) {
  const [recent, setRecent] = useState<NoteCard[]>([]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [target, setTarget] = useState(NEW);
  const [notebookId, setNotebookId] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; fallback: boolean } | null>(null);
  const [mode, setMode] = useState(draft.mode);

  useEffect(() => setMode(draft.mode), [draft]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    Promise.all([apiFetch<{ notes: NoteCard[] }>("/notes?limit=5"), apiFetch<{ notebooks: Notebook[] }>("/notebooks")])
      .then(([n, b]) => {
        if (!live) return;
        setRecent(n.notes);
        setNotebooks(b.notebooks);
        setNotebookId(b.notebooks.find((x) => x.syllabusNodeId && suggestedNodeIds.includes(x.syllabusNodeId))?.id ?? "");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, suggestedNodeIds]);

  async function save(asMode: "passage" | "reference") {
    setBusy(true);
    setError(null);
    const tagList = tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10);
    const body = {
      sourceType: "article",
      sourceId: articleId,
      mode: asMode,
      ...(asMode === "passage" ? { anchor: draft.anchor, quote: draft.quote } : {}),
      target: target === NEW ? { new: { ...(notebookId ? { notebookId } : {}), ...(tagList.length ? { tags: tagList } : {}) } } : { noteId: target },
    };
    try {
      const r = await apiFetch<{ note: { id: string }; duplicate: boolean }>("/notes/from-source", { method: "POST", body: JSON.stringify(body) });
      onSaved({ noteId: r.note.id, duplicate: r.duplicate });
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={mode === "passage" ? "Save passage to notes" : "Save reference to notes"}>
      <div className="flex flex-col gap-3">
        {mode === "passage" && draft.quote ? <blockquote className="max-h-40 overflow-auto border-l-4 border-border pl-3 text-sm italic text-muted">{draft.quote}</blockquote> : <p className="text-sm text-muted">Adds a link to this article to your note.</p>}
        <Select
          label="Save to"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          options={[{ value: NEW, label: "New note" }, ...recent.map((n) => ({ value: n.id, label: n.title || "Untitled" }))]}
        />
        {target === NEW ? (
          <>
            <Select label="Notebook" value={notebookId} onChange={(e) => setNotebookId(e.target.value)} options={[{ value: "", label: "Suggested notebook" }, ...notebooks.map((b) => ({ value: b.id, label: b.name }))]} />
            <label className="flex flex-col gap-1 text-sm font-semibold text-text">
              Tags (comma separated)
              <input value={tags} onChange={(e) => setTags(e.target.value)} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
            </label>
          </>
        ) : null}
        {error ? <Banner tone="error">{error.text}</Banner> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {error?.fallback && mode === "passage" ? (
            <Button variant="secondary" onClick={() => { setMode("reference"); void save("reference"); }} disabled={busy}>Save full reference</Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={() => save(mode)}>{mode === "passage" ? "Save passage" : "Save reference"}</Button>
        </div>
        <p className="text-xs text-muted">Quotes are kept exactly as saved. <Link href="/notes" className="underline">Open notes</Link></p>
      </div>
    </Modal>
  );
}
