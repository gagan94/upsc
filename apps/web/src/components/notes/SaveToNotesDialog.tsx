"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { TagInput } from "@/components/notes/TagInput";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { ApiError, apiFetch } from "@/lib/api";
import { topicPath } from "@/lib/notes-views";
import type { NodeRef } from "@/lib/types";

const MAX_WORDS = 1000;
const SEARCH_DEBOUNCE_MS = 250;

/** The passage the user selected in a lesson (the server checks it against the lesson text). */
export interface SourceSelection {
  activityId: string;
  /** Index of the lesson block, as a string. */
  blockId: string;
  start: number;
  end: number;
  quote: string;
}

interface TargetSection {
  id: string;
  title: string;
  topic: NodeRef | null;
}
interface TargetNote {
  id: string;
  title: string;
  updatedAt: string;
  sections: TargetSection[];
}
interface Targets {
  lesson: { id: string; title: string; topic: NodeRef | null; subject: NodeRef | null };
  recentNotes: TargetNote[];
  notesLinkedToThisLesson: TargetNote[];
  suggested: { noteId: string; sectionId: string } | null;
}
export interface SavedToNotes {
  note: { id: string; title: string };
  section: { id: string; title: string; version: number };
  source: { id: string };
  openUrl: string;
}

const NEW = "__new__";
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/**
 * "Save to notes": choose the note and the section a selected lesson passage goes into (or make a new one), add an
 * optional comment and tags. The passage and where it came from (subject, topic, lesson, lesson section) are saved
 * by the server; this dialog only sends what was selected.
 */
export function SaveToNotesDialog({
  open,
  onClose,
  selection,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  selection: SourceSelection;
  onSaved?: (saved: SavedToNotes) => void;
}) {
  const [targets, setTargets] = useState<Targets | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [q, setQ] = useState("");
  const [noteId, setNoteId] = useState<string>(NEW);
  const [sectionId, setSectionId] = useState<string>(NEW);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [comment, setComment] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; openUrl?: string } | null>(null);
  const [saved, setSaved] = useState<SavedToNotes | null>(null);
  const picked = useRef(false);
  const seq = useRef(0);

  const wordCount = words(selection.quote);
  const tooLong = wordCount > MAX_WORDS;

  // Load the picker data when opened, and again (debounced) when the user searches their notes.
  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    setLoadState("loading");
    const timer = setTimeout(
      () => {
        const qs = new URLSearchParams({ sourceType: "lesson", sourceId: selection.activityId });
        if (q.trim()) qs.set("q", q.trim());
        apiFetch<Targets>(`/notes/save-targets?${qs.toString()}`)
          .then((t) => {
            if (mine !== seq.current) return;
            setTargets(t);
            setLoadState("ready");
            if (!picked.current && t.suggested) {
              picked.current = true;
              setNoteId(t.suggested.noteId);
              setSectionId(t.suggested.sectionId);
            }
          })
          .catch((e) => {
            if (mine === seq.current) setLoadState(e instanceof ApiError && e.status === 402 ? "error" : "error");
          });
      },
      q ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [open, q, selection.activityId]);

  // Defaults for the "new" choices come from the lesson.
  useEffect(() => {
    if (!targets) return;
    setNewNoteTitle((cur) => cur || targets.lesson.title);
    setNewSectionTitle((cur) => cur || targets.lesson.topic?.title || "");
  }, [targets]);

  const allNotes = useMemo(() => {
    const seen = new Set<string>();
    return [...(targets?.notesLinkedToThisLesson ?? []), ...(targets?.recentNotes ?? [])].filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)));
  }, [targets]);
  const linkedIds = new Set(targets?.notesLinkedToThisLesson.map((n) => n.id));
  const chosen = allNotes.find((n) => n.id === noteId) ?? null;

  const chooseNote = (id: string) => {
    picked.current = true;
    setNoteId(id);
    const n = allNotes.find((x) => x.id === id);
    const suggestedHere = targets?.suggested?.noteId === id ? targets.suggested.sectionId : null;
    setSectionId(id === NEW ? NEW : (suggestedHere ?? n?.sections[0]?.id ?? NEW));
  };

  const save = async () => {
    if (busy || tooLong) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        source: { type: "lesson", ...selection },
        target: noteId === NEW ? { newNote: { title: newNoteTitle.trim() || targets?.lesson.title || "Saved from lesson" } } : { noteId },
        section: noteId !== NEW && sectionId !== NEW ? { sectionId } : { newSection: { title: newSectionTitle.trim() } },
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(tags.length ? { tags } : {}),
      };
      const result = await apiFetch<SavedToNotes>("/notes/from-source", { method: "POST", body: JSON.stringify(body) });
      setSaved(result);
      onSaved?.(result);
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_saved") setError({ text: "This passage is already saved in that section.", openUrl: String(e.details.openUrl ?? "") || undefined });
      else if (e instanceof ApiError && e.code === "quote_mismatch") setError({ text: "The lesson text changed. Close this and select the passage again." });
      else if (e instanceof ApiError && e.code === "quote_too_long") setError({ text: `You can save at most ${MAX_WORDS} words at a time.` });
      else if (e instanceof ApiError && e.status === 402) setError({ text: "Saving to notes isn't part of your plan." });
      else if (e instanceof ApiError && e.code === "limit_reached") setError({ text: "That note already has the most sections allowed. Pick another note or a section." });
      else setError({ text: "We couldn't save this. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setSaved(null);
    setError(null);
  };

  return (
    <Modal open={open} onClose={onClose} title="Save to notes">
      {saved ? (
        <div className="flex flex-col gap-3" role="status">
          <p className="text-sm text-text">
            Saved to <strong>{saved.note.title}</strong> › <strong>{saved.section.title}</strong>.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Done
            </Button>
            <Link href={saved.openUrl} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
              Open note
            </Link>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <figure className="rounded-card border border-border bg-bg p-3">
            <blockquote className="line-clamp-4 whitespace-pre-line text-sm text-text">{selection.quote}</blockquote>
            <figcaption className="mt-1 text-xs text-muted">
              {targets ? [topicPath(targets.lesson.subject, targets.lesson.topic), targets.lesson.title].filter(Boolean).join(" · ") : "Loading…"} · {wordCount} {wordCount === 1 ? "word" : "words"}
            </figcaption>
          </figure>
          {tooLong ? <Banner tone="error">That is {wordCount} words. You can save at most {MAX_WORDS} words at a time. Select a shorter passage.</Banner> : null}

          {loadState === "error" ? <Banner tone="error">We couldn&apos;t load your notes. Close this and try again.</Banner> : null}

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-text">Note</legend>
            <Field label="Search your notes" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            {loadState === "loading" && !targets ? <p role="status" className="text-sm text-muted">Loading your notes…</p> : null}
            <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto" aria-label="Notes">
              <li>
                <label className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text">
                  <input type="radio" name="note" checked={noteId === NEW} onChange={() => chooseNote(NEW)} />
                  <span className="font-semibold">New note</span>
                </label>
              </li>
              {allNotes.map((n) => (
                <li key={n.id}>
                  <label className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text">
                    <input type="radio" name="note" checked={noteId === n.id} onChange={() => chooseNote(n.id)} />
                    <span className="min-w-0 flex-1 truncate">{n.title}</span>
                    {linkedIds.has(n.id) ? <span className="text-xs text-muted">Already has passages from this lesson</span> : null}
                  </label>
                </li>
              ))}
            </ul>
            {noteId === NEW ? <Field label="New note title" value={newNoteTitle} maxLength={200} onChange={(e) => setNewNoteTitle(e.target.value)} /> : null}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-text">Section</legend>
            {noteId === NEW ? (
              <Field label="Section name" value={newSectionTitle} maxLength={120} placeholder="Section 1" onChange={(e) => setNewSectionTitle(e.target.value)} />
            ) : (
              <>
                <ul className="flex flex-col gap-1" aria-label="Sections">
                  {(chosen?.sections ?? []).map((s) => (
                    <li key={s.id}>
                      <label className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text">
                        <input type="radio" name="section" checked={sectionId === s.id} onChange={() => setSectionId(s.id)} />
                        <span className="flex-1">{s.title}</span>
                        {s.topic ? <span className="text-xs text-muted">{s.topic.title}</span> : null}
                      </label>
                    </li>
                  ))}
                  <li>
                    <label className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text">
                      <input type="radio" name="section" checked={sectionId === NEW} onChange={() => setSectionId(NEW)} />
                      <span className="font-semibold">New section</span>
                    </label>
                  </li>
                </ul>
                {sectionId === NEW ? <Field label="New section name" value={newSectionTitle} maxLength={120} onChange={(e) => setNewSectionTitle(e.target.value)} /> : null}
              </>
            )}
          </fieldset>

          <Field label="Add a comment (optional)" multiline rows={2} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
          <TagInput tags={tags} onChange={setTags} />

          {error ? (
            <Banner tone="error">
              {error.text}{" "}
              {error.openUrl ? (
                <Link href={error.openUrl} className="font-semibold text-primary">
                  Open it
                </Link>
              ) : null}
            </Banner>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={tooLong || loadState === "error" || (loadState === "loading" && !targets)} onClick={reset}>
              Save to notes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
