"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ConflictBanner } from "@/components/notes/ConflictBanner";
import { RichTextArea } from "@/components/notes/RichTextArea";
import { TopicPicker } from "@/components/notes/TopicPicker";
import { useSectionAutosave } from "@/components/notes/useNoteAutosave";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { stripExcerpts } from "@/lib/notes-views";
import type { NoteDoc, NoteSection, SourceExcerpt, TopicRef } from "@/lib/types";

const STATUS_TEXT = {
  saved: "Saved",
  dirty: "Unsaved changes",
  saving: "Saving…",
  error: "Not saved — check your connection",
  conflict: "Not saved — this section changed elsewhere",
} as const;

/** What the note page needs from each section editor: whether it has unsaved work, a way to save it, and to refresh one excerpt. */
export interface SectionHandle {
  unsynced: boolean;
  flush: () => Promise<boolean>;
  updateExcerpt: (next: SourceExcerpt) => void;
}

export function SectionEditor({
  noteId,
  section,
  noteTopic,
  position,
  count,
  highlighted,
  highlightedExcerptId,
  handleRef,
  onUnsyncedChange,
  onTitleChange,
  onReload,
  onCopyCreated,
  onMove,
  onDelete,
  onReviewExcerpt,
}: {
  noteId: string;
  section: NoteSection;
  /** The note's own topic, shown as the fallback while this section has none. */
  noteTopic: TopicRef | null;
  position: number;
  count: number;
  highlighted: boolean;
  highlightedExcerptId: string | null;
  handleRef: Ref<SectionHandle>;
  onUnsyncedChange: (sectionId: string, unsynced: boolean) => void;
  onTitleChange: (sectionId: string, title: string) => void;
  /** The server's newer version was chosen: replace this section with it. */
  onReload: (latest: NoteSection) => void;
  onCopyCreated: (copy: NoteSection) => void;
  onMove: (sectionId: string, delta: -1 | 1) => void;
  onDelete: (sectionId: string) => void;
  onReviewExcerpt: (excerpt: SourceExcerpt) => void;
}) {
  const auto = useSectionAutosave(noteId, section.id, section.version);
  const [title, setTitle] = useState(section.title);
  const [topic, setTopic] = useState<TopicRef | null>(section.topic);
  const [excerpts, setExcerpts] = useState(section.excerpts);
  const [initialDoc, setInitialDoc] = useState<NoteDoc>(section.doc);
  const [editorKey, setEditorKey] = useState(0);
  const docRef = useRef<NoteDoc>(section.doc);
  const [busy, setBusy] = useState(false);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const excerptsRef = useRef(excerpts);
  excerptsRef.current = excerpts;

  useImperativeHandle(
    handleRef,
    () => ({
      unsynced: auto.unsynced,
      flush: auto.flush,
      // Remount the editor so the block shows the new status, keeping whatever the user has typed since the last save.
      updateExcerpt: (next) => {
        setExcerpts((cur) => cur.map((x) => (x.id === next.id ? next : x)));
        setInitialDoc(docRef.current);
        setEditorKey((k) => k + 1);
      },
    }),
    [auto.unsynced, auto.flush],
  );

  useEffect(() => {
    onUnsyncedChange(section.id, auto.unsynced);
  }, [auto.unsynced, onUnsyncedChange, section.id]);

  useEffect(() => {
    if (highlighted) rootRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [highlighted]);

  const keepCopy = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { section: created } = await apiFetch<{ section: NoteSection }>(`/notes/${encodeURIComponent(noteId)}/sections`, {
        method: "POST",
        body: JSON.stringify({ title: `${title.trim() || "Untitled section"} (my version)`.slice(0, 120), afterSectionId: section.id }),
      });
      const { section: filled } = await apiFetch<{ section: NoteSection }>(`/notes/${encodeURIComponent(noteId)}/sections/${encodeURIComponent(created.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ version: created.version, doc: stripExcerpts(docRef.current) }),
      });
      setCopyId(filled.id);
      onCopyCreated(filled);
    } catch {
      setError("We couldn't save a copy. Your text is still on this page; copy it before leaving.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      ref={rootRef}
      id={`section-${section.id}`}
      aria-label={`Section ${position + 1}`}
      data-highlighted={highlighted || undefined}
      className={`flex flex-col gap-3 rounded-card border bg-surface p-4 ${highlighted ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label={`Section ${position + 1} title`}
          value={title}
          maxLength={120}
          onChange={(e) => {
            setTitle(e.target.value);
            onTitleChange(section.id, e.target.value);
            auto.update({ title: e.target.value.trim() || "Untitled section" });
          }}
          onBlur={() => void auto.flush()}
          className="min-w-0 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-base font-semibold text-text"
        />
        <p role="status" aria-live="polite" className="text-xs text-muted">
          {STATUS_TEXT[auto.status]}
        </p>
        {auto.status === "error" ? (
          <Button size="sm" variant="secondary" onClick={() => void auto.flush()}>
            Retry
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" disabled={position === 0} onClick={() => onMove(section.id, -1)} aria-label={`Move section ${position + 1} up`}>
          Up
        </Button>
        <Button size="sm" variant="secondary" disabled={position === count - 1} onClick={() => onMove(section.id, 1)} aria-label={`Move section ${position + 1} down`}>
          Down
        </Button>
        <Button size="sm" variant="secondary" disabled={count <= 1} onClick={() => onDelete(section.id)} aria-label={`Delete section ${position + 1}`}>
          Delete section
        </Button>
      </div>

      {auto.conflict ? (
        <ConflictBanner
          noun="section"
          busy={busy}
          copyId={copyId}
          copyHref={copyId ? `#section-${copyId}` : undefined}
          onKeepCopy={() => void keepCopy()}
          onLoadLatest={() => auto.conflict && onReload(auto.conflict)}
        />
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}

      <TopicPicker
        label="Section topic"
        value={topic}
        inheritedFrom={noteTopic}
        onChange={(t) => {
          setTopic(t);
          auto.update({ syllabusNodeId: t?.id ?? null });
          void auto.flush();
        }}
      />

      <RichTextArea
        key={editorKey}
        label={`Section ${position + 1} text`}
        initialDoc={initialDoc}
        excerpts={excerpts}
        highlightedExcerptId={highlightedExcerptId}
        onReviewExcerpt={(id) => {
          const x = excerptsRef.current.find((e) => e.id === id);
          if (x) onReviewExcerpt(x);
        }}
        onChange={(doc) => {
          docRef.current = doc;
          auto.update({ doc });
        }}
        onBlur={() => void auto.flush()}
      />
    </section>
  );
}
