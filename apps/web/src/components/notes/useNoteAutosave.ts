"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import type { NoteDetail, NoteDoc } from "@/lib/types";

export interface NotePatchFields {
  title?: string;
  doc?: NoteDoc;
  tags?: string[];
  notebookId?: string;
  syllabusNodeId?: string | null;
}
export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export const AUTOSAVE_DELAY_MS = 3000;
export const draftKey = (noteId: string): string => `note-draft:${noteId}`;

function writeDraft(noteId: string, pending: NotePatchFields): void {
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
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [conflict, setConflict] = useState<NoteDetail | null>(null);
  const versionRef = useRef(initialVersion);
  const pendingRef = useRef<NotePatchFields>({});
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
    pendingRef.current = {};
    setStatus("saving");
    try {
      const { note } = await apiFetch<{ note: NoteDetail }>(`/notes/${encodeURIComponent(noteId)}`, {
        method: "PATCH",
        body: JSON.stringify({ version: versionRef.current, ...sent }),
      });
      versionRef.current = note.version;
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
        setConflict((e.details.current as NoteDetail | undefined) ?? null);
        setStatus("conflict");
      } else {
        setStatus("error");
      }
      return false;
    }
  }, [noteId]);

  const update = useCallback(
    (patch: NotePatchFields) => {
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
    (note: NoteDetail) => {
      versionRef.current = note.version;
      pendingRef.current = {};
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
