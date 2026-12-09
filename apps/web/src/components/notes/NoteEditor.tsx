"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConflictBanner } from "@/components/notes/ConflictBanner";
import { LeaveDraftDialog } from "@/components/notes/LeaveDraftDialog";
import { RichTextArea } from "@/components/notes/RichTextArea";
import { SourcePanel } from "@/components/notes/SourcePanel";
import { TagInput } from "@/components/notes/TagInput";
import { useNoteAutosave } from "@/components/notes/useNoteAutosave";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { apiFetch } from "@/lib/api";
import type { NoteDetail, NoteDoc, Notebook } from "@/lib/types";

const STATUS_TEXT = {
  saved: "Autosave on · Saved",
  dirty: "Autosave on · Unsaved changes",
  saving: "Autosave on · Saving…",
  error: "Not saved — check your connection",
  conflict: "Not saved — this note changed elsewhere",
} as const;

export function NoteEditor({ note, notebooks }: { note: NoteDetail; notebooks: Notebook[] }) {
  const router = useRouter();
  const auto = useNoteAutosave(note.id, note.version);
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState(note.tags);
  const [notebookId, setNotebookId] = useState(note.notebook.id);
  const [nodeId, setNodeId] = useState(note.syllabusNodeId ?? "");
  const [initialDoc, setInitialDoc] = useState<NoteDoc>(note.doc);
  const [editorKey, setEditorKey] = useState(0);
  const docRef = useRef<NoteDoc>(note.doc);
  const [busy, setBusy] = useState(false);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Browser close/reload while there is something unsaved.
  useEffect(() => {
    if (!auto.unsynced) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [auto.unsynced]);

  const subjects = notebooks.filter((n) => n.syllabusNodeId);

  const loadLatest = (latest: NoteDetail) => {
    auto.adopt(latest);
    setTitle(latest.title);
    setTags(latest.tags);
    setNotebookId(latest.notebook.id);
    setNodeId(latest.syllabusNodeId ?? "");
    docRef.current = latest.doc;
    setInitialDoc(latest.doc);
    setEditorKey((k) => k + 1);
    setCopyId(null);
  };

  const keepCopy = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { note: copy } = await apiFetch<{ note: { id: string } }>("/notes", {
        method: "POST",
        body: JSON.stringify({ title: `${title.trim() || "Untitled note"} (conflict copy)`.slice(0, 200), notebookId, tags, doc: docRef.current }),
      });
      setCopyId(copy.id);
    } catch {
      setError("We couldn't save a copy. Your text is still on this page; copy it before leaving.");
    } finally {
      setBusy(false);
    }
  };

  const doLoadLatest = () => {
    if (auto.conflict) loadLatest(auto.conflict);
  };

  const back = () => {
    if (auto.unsynced) setLeaveOpen(true);
    else router.push("/notes");
  };
  const saveAndLeave = async () => {
    setBusy(true);
    const ok = await auto.flush();
    setBusy(false);
    if (ok) router.push("/notes");
    else setLeaveOpen(false);
  };

  const act = async (fn: () => Promise<void>, failure: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError(failure);
      setBusy(false);
    }
  };
  const remove = () =>
    act(async () => {
      await apiFetch(`/notes/${note.id}`, { method: "DELETE" });
      router.push("/notes");
    }, "We couldn't delete this note.");
  const duplicate = () =>
    act(async () => {
      const { note: copy } = await apiFetch<{ note: { id: string } }>(`/notes/${note.id}/duplicate`, { method: "POST" });
      router.push(`/notes/${copy.id}`);
    }, "We couldn't duplicate this note.");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={back} className="text-sm font-semibold text-primary">
          ← Back to notes
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" aria-live="polite" className="text-sm text-muted">
            {STATUS_TEXT[auto.status]}
          </p>
          {auto.status === "error" ? (
            <Button size="sm" variant="secondary" onClick={() => void auto.flush()}>
              Retry
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => void duplicate()}>
            Duplicate
          </Button>
          <Button size="sm" variant="danger" onClick={() => void remove()}>
            Delete note
          </Button>
        </div>
      </div>

      {auto.conflict ? <ConflictBanner busy={busy} copyId={copyId} onKeepCopy={() => void keepCopy()} onLoadLatest={doLoadLatest} /> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}

      <Field
        label="Title"
        value={title}
        maxLength={200}
        onChange={(e) => {
          setTitle(e.target.value);
          auto.update({ title: e.target.value.trim() || "Untitled note" });
        }}
        onBlur={() => void auto.flush()}
      />

      <RichTextArea
        key={editorKey}
        initialDoc={initialDoc}
        onChange={(doc) => {
          docRef.current = doc;
          auto.update({ doc });
        }}
        onBlur={() => void auto.flush()}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Notebook"
          value={notebookId}
          onChange={(e) => {
            setNotebookId(e.target.value);
            auto.update({ notebookId: e.target.value });
          }}
          options={notebooks.map((n) => ({ value: n.id, label: n.name }))}
        />
        <Select
          label="Subject"
          value={nodeId}
          onChange={(e) => {
            setNodeId(e.target.value);
            auto.update({ syllabusNodeId: e.target.value || null });
          }}
          options={[{ value: "", label: "None" }, ...subjects.map((n) => ({ value: n.syllabusNodeId as string, label: n.name }))]}
        />
      </div>
      <TagInput
        tags={tags}
        onChange={(t) => {
          setTags(t);
          auto.update({ tags: t });
        }}
      />
      <SourcePanel noteId={note.id} sources={note.sources ?? []} />
      <p className="text-xs text-muted">
        <Link href="/notes/trash" className="text-primary">
          Deleted notes
        </Link>{" "}
        are kept for 30 days.
      </p>
      <LeaveDraftDialog open={leaveOpen} busy={busy} onSaveAndLeave={() => void saveAndLeave()} onLeave={() => router.push("/notes")} onStay={() => setLeaveOpen(false)} />
    </div>
  );
}
