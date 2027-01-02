"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createRef, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ConflictBanner } from "@/components/notes/ConflictBanner";
import { LeaveDraftDialog } from "@/components/notes/LeaveDraftDialog";
import { SectionEditor, type SectionHandle } from "@/components/notes/SectionEditor";
import { SourceStatusDialog } from "@/components/notes/SourceStatusDialog";
import { TagInput } from "@/components/notes/TagInput";
import { TopicPicker } from "@/components/notes/TopicPicker";
import { useNoteAutosave } from "@/components/notes/useNoteAutosave";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { AddToRevisionDialog } from "@/components/revision/AddToRevisionDialog";
import { apiFetch } from "@/lib/api";
import { topicPath } from "@/lib/notes-views";
import type { NoteDetail, NoteSection, Notebook, SourceExcerpt, TopicRef } from "@/lib/types";

const STATUS_TEXT = {
  saved: "Autosave on · Saved",
  dirty: "Autosave on · Unsaved changes",
  saving: "Autosave on · Saving…",
  error: "Not saved — check your connection",
  conflict: "Not saved — this note changed elsewhere",
} as const;

const MAX_SECTIONS = 50;

interface Deleted {
  id: string;
  title: string;
}

export function NoteEditor({
  note,
  notebooks,
  focusSectionId = null,
  focusSourceId = null,
  isNew = false,
}: {
  note: NoteDetail;
  notebooks: Notebook[];
  /** `?section=` from a search result or "Open" link: scrolled to and briefly highlighted. */
  focusSectionId?: string | null;
  focusSourceId?: string | null;
  /** Just created with "New note": start by naming it. */
  isNew?: boolean;
}) {
  const router = useRouter();
  const auto = useNoteAutosave(note.id, note.version);
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState(note.tags);
  const [notebookId, setNotebookId] = useState(note.notebook.id);
  const [topic, setTopic] = useState<TopicRef | null>(note.topic);
  const [sections, setSections] = useState<NoteSection[]>(note.sections);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revs, setRevs] = useState<Record<string, number>>({});
  const [titles, setTitles] = useState<Record<string, string>>(() => Object.fromEntries(note.sections.map((s) => [s.id, s.title])));
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const [reviewing, setReviewing] = useState<SourceExcerpt | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(focusSectionId);
  const handles = useRef(new Map<string, RefObject<SectionHandle | null>>());
  const unsyncedSections = useRef(new Set<string>());
  const [, force] = useState(0);

  const handleFor = (id: string): RefObject<SectionHandle | null> => {
    let h = handles.current.get(id);
    if (!h) {
      h = createRef<SectionHandle>();
      handles.current.set(id, h);
    }
    return h;
  };
  const onUnsyncedChange = useCallback((id: string, unsynced: boolean) => {
    const set = unsyncedSections.current;
    if (unsynced === set.has(id)) return;
    if (unsynced) set.add(id);
    else set.delete(id);
    force((n) => n + 1);
  }, []);

  const anyUnsynced = auto.unsynced || unsyncedSections.current.size > 0;
  const flushAll = async (): Promise<boolean> => {
    const results = await Promise.all([auto.flush(), ...[...handles.current.values()].map((h) => h.current?.flush() ?? Promise.resolve(true))]);
    return results.every(Boolean);
  };

  // Browser close/reload while there is something unsaved.
  useEffect(() => {
    if (!anyUnsynced) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyUnsynced]);

  // The section highlight from a deep link fades after a few seconds.
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 4000);
    return () => clearTimeout(t);
  }, [highlight]);

  const loadLatest = (latest: NoteDetail) => {
    auto.adopt(latest);
    setTitle(latest.title);
    setTags(latest.tags);
    setNotebookId(latest.notebook.id);
    setTopic(latest.topic);
  };

  const back = () => {
    if (anyUnsynced) setLeaveOpen(true);
    else router.push("/notes");
  };
  const saveAndLeave = async () => {
    setBusy(true);
    const ok = await flushAll();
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
      return;
    }
    setBusy(false);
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

  // ---- sections ------------------------------------------------------------------------------------------------
  const addSection = () =>
    act(async () => {
      const { section } = await apiFetch<{ section: NoteSection }>(`/notes/${note.id}/sections`, { method: "POST", body: JSON.stringify({}) });
      setSections((cur) => [...cur, section]);
      setTitles((cur) => ({ ...cur, [section.id]: section.title }));
      setHighlight(section.id);
    }, "We couldn't add a section.");

  const deleteSection = (id: string) =>
    act(async () => {
      const s = sections.find((x) => x.id === id);
      await apiFetch(`/notes/${note.id}/sections/${id}`, { method: "DELETE" });
      unsyncedSections.current.delete(id);
      setSections((cur) => cur.filter((x) => x.id !== id));
      setDeleted({ id, title: titles[id] ?? s?.title ?? "Section" });
    }, "We couldn't delete this section.");

  const undoDelete = () =>
    act(async () => {
      if (!deleted) return;
      const { section } = await apiFetch<{ section: NoteSection }>(`/notes/${note.id}/sections/${deleted.id}/restore`, { method: "POST" });
      setSections((cur) => [...cur.filter((x) => x.id !== section.id), section].sort((a, b) => a.position - b.position));
      setTitles((cur) => ({ ...cur, [section.id]: section.title }));
      setDeleted(null);
      setHighlight(section.id);
    }, "We couldn't undo the delete.");

  const moveSection = (id: string, delta: -1 | 1) =>
    act(async () => {
      const i = sections.findIndex((s) => s.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= sections.length) return;
      const next = [...sections];
      [next[i], next[j]] = [next[j], next[i]];
      await apiFetch(`/notes/${note.id}/sections/order`, { method: "PATCH", body: JSON.stringify({ order: next.map((s) => s.id) }) });
      setSections(next.map((s, p) => ({ ...s, position: p })));
    }, "We couldn't move this section.");

  const reloadSection = (latest: NoteSection) => {
    setSections((cur) => cur.map((s) => (s.id === latest.id ? latest : s)));
    setTitles((cur) => ({ ...cur, [latest.id]: latest.title }));
    setRevs((cur) => ({ ...cur, [latest.id]: (cur[latest.id] ?? 0) + 1 }));
    unsyncedSections.current.delete(latest.id);
  };
  /** A copy was created next to a section: take the server's order (editors keep their own unsaved text). */
  const copyCreated = (copy: NoteSection) => {
    setTitles((cur) => ({ ...cur, [copy.id]: copy.title }));
    void apiFetch<{ note: NoteDetail }>(`/notes/${note.id}`)
      .then(({ note: fresh }) => setSections((cur) => fresh.sections.map((s) => cur.find((x) => x.id === s.id) ?? s)))
      .catch(() => setSections((cur) => (cur.some((s) => s.id === copy.id) ? cur : [...cur, copy])));
  };

  const sources = useMemo(() => {
    const seen = new Map<string, { title: string; count: number }>();
    for (const s of sections)
      for (const x of s.excerpts) {
        const cur = seen.get(x.sourceId);
        seen.set(x.sourceId, { title: x.lessonTitle, count: (cur?.count ?? 0) + 1 });
      }
    return [...seen.values()];
  }, [sections]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={back} className="text-sm font-semibold text-primary">
          ← Back to notes
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" aria-live="polite" className="text-sm text-muted">
            {anyUnsynced && auto.status === "saved" ? STATUS_TEXT.dirty : STATUS_TEXT[auto.status]}
          </p>
          {auto.status === "error" ? (
            <Button size="sm" variant="secondary" onClick={() => void auto.flush()}>
              Retry
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => void Promise.resolve(auto.flush()).finally(() => setRevisionOpen(true))}>
            Add to revision
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void duplicate()}>
            Duplicate
          </Button>
          <Button size="sm" variant="danger" onClick={() => void remove()}>
            Delete note
          </Button>
        </div>
      </div>

      {auto.conflict ? <ConflictBanner noun="note" busy={busy} copyId={null} onLoadLatest={() => auto.conflict && loadLatest(auto.conflict)} /> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}

      <Field
        label="Title"
        value={title}
        autoFocus={isNew}
        onFocus={isNew ? (e) => e.currentTarget.select() : undefined}
        maxLength={200}
        onChange={(e) => {
          setTitle(e.target.value);
          auto.update({ title: e.target.value.trim() || "Untitled note" });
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
        <div className="flex flex-col justify-end">
          <TopicPicker
            label="Topic"
            value={topic}
            onChange={(t) => {
              setTopic(t);
              auto.update({ syllabusNodeId: t?.id ?? null });
              void auto.flush();
            }}
          />
        </div>
      </div>
      <TagInput
        tags={tags}
        onChange={(t) => {
          setTags(t);
          auto.update({ tags: t });
        }}
      />

      <nav aria-label="Sections" className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-text">Sections</h2>
        <ol className="flex flex-wrap gap-2">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#section-${s.id}`} className="inline-flex flex-col rounded-control border border-border bg-surface px-3 py-1.5 text-sm text-text hover:bg-bg">
                <span className="font-semibold">
                  {i + 1}. {titles[s.id] || s.title}
                </span>
                {s.topic ? <span className="text-xs text-muted">{topicPath(s.topic.subject, s.topic)}</span> : null}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {deleted ? (
        <Banner tone="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>Section “{deleted.title}” deleted.</span>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => void undoDelete()}>
              Undo
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setDeleted(null)}>
              Dismiss
            </Button>
          </div>
        </Banner>
      ) : null}

      <div className="flex flex-col gap-4">
        {sections.map((s, i) => (
          <SectionEditor
            key={`${s.id}:${revs[s.id] ?? 0}`}
            noteId={note.id}
            section={s}
            noteTopic={topic}
            position={i}
            count={sections.length}
            highlighted={highlight === s.id}
            highlightedExcerptId={focusSourceId}
            handleRef={handleFor(s.id)}
            onUnsyncedChange={onUnsyncedChange}
            onTitleChange={(id, value) => setTitles((cur) => ({ ...cur, [id]: value }))}
            onReload={reloadSection}
            onCopyCreated={copyCreated}
            onMove={(id, d) => void moveSection(id, d)}
            onDelete={(id) => void deleteSection(id)}
            onReviewExcerpt={setReviewing}
          />
        ))}
      </div>

      <div>
        <Button variant="secondary" disabled={busy || sections.length >= MAX_SECTIONS} onClick={() => void addSection()}>
          Add section
        </Button>
        {sections.length >= MAX_SECTIONS ? <span className="ml-2 text-xs text-muted">A note can have at most {MAX_SECTIONS} sections.</span> : null}
        <Button className="ml-2" variant="secondary" onClick={() => void Promise.resolve(auto.flush()).finally(() => setRevisionOpen(true))}>
          Save & add to revision
        </Button>
      </div>

      {sources.length ? (
        <section aria-label="Linked sources" className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold text-text">Linked sources</h2>
          <ul className="text-sm text-muted">
            {sources.map((x) => (
              <li key={x.title}>
                {x.title} · {x.count} saved {x.count === 1 ? "passage" : "passages"}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-xs text-muted">
        <Link href="/notes/trash" className="text-primary">
          Deleted notes
        </Link>{" "}
        are kept for 30 days.
      </p>

      <SourceStatusDialog
        noteId={note.id}
        source={reviewing}
        onClose={() => setReviewing(null)}
        onResolved={(next) => {
          setSections((cur) => cur.map((s) => (s.id === next.sectionId ? { ...s, excerpts: s.excerpts.map((x) => (x.id === next.id ? next : x)) } : s)));
          handles.current.get(next.sectionId)?.current?.updateExcerpt(next);
        }}
      />
      {revisionOpen ? (
        <AddToRevisionDialog
          open
          onClose={() => setRevisionOpen(false)}
          choices={sections.map((s, i) => ({ label: s.title || `Section ${i + 1}`, source: { type: "note_section" as const, id: s.id } }))}
        />
      ) : null}
      <LeaveDraftDialog open={leaveOpen} busy={busy} onSaveAndLeave={() => void saveAndLeave()} onLeave={() => router.push("/notes")} onStay={() => setLeaveOpen(false)} />
    </div>
  );
}
