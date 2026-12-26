"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import type { NoteDetail, NoteDoc, NoteSection } from "@/lib/types";

/** Fields of a note's own details. Section text goes through `useSectionAutosave`. */
export interface NotePatchFields {
  title?: string;
  tags?: string[];
  notebookId?: string;
  syllabusNodeId?: string | null;
  pinned?: boolean;
}
/** Fields of one section. */
export interface SectionPatchFields {
  title?: string;
  doc?: NoteDoc;
  syllabusNodeId?: string | null;
}
export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export const AUTOSAVE_DELAY_MS = 3000;
export const draftKey = (noteId: string): string => `note-draft:${noteId}`;

function writeDraft(noteId: string, pending: object): void {
  try {
    window.localStorage.setItem(draftKey(noteId), JSON.stringify(pending));
  } catch {
    /* storage full or unavailable: the retry button still works from memory */
  }
}
function clearDraft(noteId: string): void {
  try {
    window.localStorage.removeItem(draftKey(noteId));
  } catch {
    /* ignore */
  }
}

/**
 * Debounced, version-checked saving of one note. `update` records changes, a save is sent 3 s after
 * the last change (or on `flush`), always with the version held here; the held version follows the
 * server's response. A failed save keeps the changes (in memory and in localStorage) for a retry;
 * a 409 `version_conflict` stops saving and exposes the server's current note.
 */
export function useNoteAutosave(noteId: string, initialVersion: number, delayMs: number = AUTOSAVE_DELAY_MS) {
  return useAutosave<NotePatchFields, NoteDetail>({ path: `/notes/${encodeURIComponent(noteId)}`, draftId: noteId, responseKey: "note", initialVersion, delayMs });
}

/** The same for one section of a note (its own version, so editing one section never blocks another). */
export function useSectionAutosave(noteId: string, sectionId: string, initialVersion: number, delayMs: number = AUTOSAVE_DELAY_MS) {
  return useAutosave<SectionPatchFields, NoteSection>({
    path: `/notes/${encodeURIComponent(noteId)}/sections/${encodeURIComponent(sectionId)}`,
    draftId: `section:${sectionId}`,
    responseKey: "section",
    initialVersion,
    delayMs,
  });
}

function useAutosave<F extends object, R extends { version: number }>({
  path,
  draftId: noteId,
  responseKey,
  initialVersion,
  delayMs,
}: {
  path: string;
  draftId: string;
  responseKey: "note" | "section";
  initialVersion: number;
  delayMs: number;
}) {
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [conflict, setConflict] = useState<R | null>(null);
  const versionRef = useRef(initialVersion);
  const pendingRef = useRef<F>({} as F);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const stoppedRef = useRef(false); // conflict: no more automatic saves

  const hasPending = () => Object.keys(pendingRef.current).length > 0;

  /** Resolves true when nothing is left unsaved. */
  const save = useCallback(async (): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (stoppedRef.current || inFlightRef.current) return false;
    if (Object.keys(pendingRef.current).length === 0) return true;
    inFlightRef.current = true;
    const sent = pendingRef.current;
    pendingRef.current = {} as F;
    setStatus("saving");
    try {
      const res = await apiFetch<Record<string, R>>(path, {
        method: "PATCH",
        body: JSON.stringify({ version: versionRef.current, ...sent }),
      });
      versionRef.current = res[responseKey].version;
      inFlightRef.current = false;
      if (Object.keys(pendingRef.current).length > 0) {
        setStatus("dirty");
        return await save();
      }
      clearDraft(noteId);
      setStatus("saved");
      return true;
    } catch (e) {
      inFlightRef.current = false;
      pendingRef.current = { ...sent, ...pendingRef.current };
      writeDraft(noteId, pendingRef.current);
      if (e instanceof ApiError && e.status === 409 && e.code === "version_conflict") {
        stoppedRef.current = true;
        setConflict((e.details.current as R | undefined) ?? null);
        setStatus("conflict");
      } else {
        setStatus("error");
      }
      return false;
    }
  }, [noteId, path, responseKey]);

  const update = useCallback(
    (patch: F) => {
      pendingRef.current = { ...pendingRef.current, ...patch };
      if (stoppedRef.current) return;
      setStatus((s) => (s === "saving" ? s : "dirty"));
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void save(), delayMs);
    },
    [delayMs, save],
  );

  /** Adopt the server's current note after a conflict: drop local changes and continue from its version. */
  const adopt = useCallback(
    (note: R) => {
      versionRef.current = note.version;
      pendingRef.current = {} as F;
      stoppedRef.current = false;
      inFlightRef.current = false;
      clearDraft(noteId);
      setConflict(null);
      setStatus("saved");
    },
    [noteId],
  );

  /** Stop the debounce timer on unmount (a pending change is sent by `flush` from the blur/leave handlers). */
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const unsynced = status === "dirty" || status === "saving" || status === "error" || status === "conflict";
  return { status, conflict, unsynced, update, flush: save, adopt, hasPending };
}
