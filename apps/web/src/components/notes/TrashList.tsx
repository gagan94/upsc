"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorPanel } from "@/components/ErrorPanel";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import { formatUpdated } from "@/lib/notes-views";
import type { NoteCard } from "@/lib/types";

export function TrashList({ notes: initial }: { notes: NoteCard[] }) {
  const [notes, setNotes] = useState(initial);
  const [confirm, setConfirm] = useState<NoteCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (fn: () => Promise<void>, failure: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const restore = (n: NoteCard) =>
    act(async () => {
      await apiFetch(`/notes/${n.id}/restore`, { method: "POST" });
      setNotes((cur) => cur.filter((x) => x.id !== n.id));
    }, "We couldn't restore that note.");
  const forever = (n: NoteCard) =>
    act(async () => {
      await apiFetch(`/notes/${n.id}/permanent`, { method: "DELETE" });
      setNotes((cur) => cur.filter((x) => x.id !== n.id));
      setConfirm(null);
    }, "We couldn't delete that note.");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/notes" className="text-sm font-semibold text-primary">
          ← Back to notes
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-text">Trash</h1>
        <p className="mt-1 text-sm text-muted">Deleted notes are kept for 30 days, then removed for good.</p>
      </div>
      {error ? <ErrorPanel embedded title={error} /> : null}
      {notes.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-6 text-center text-sm text-muted">Trash is empty.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Deleted notes">
          {notes.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface p-3">
              <div>
                <p className="text-base font-semibold text-text">{n.title}</p>
                <p className="text-xs text-muted">
                  {n.notebook.name} · Deleted {n.deletedAt ? formatUpdated(n.deletedAt) : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void restore(n)} aria-label={`Restore ${n.title}`}>
                  Restore
                </Button>
                <Button size="sm" variant="danger" onClick={() => setConfirm(n)} aria-label={`Delete ${n.title} forever`}>
                  Delete forever
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title="Delete forever?">
        <p className="text-sm text-text">“{confirm?.title}” will be removed permanently. This can&apos;t be undone.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={() => confirm && void forever(confirm)}>
            Delete forever
          </Button>
        </div>
      </Modal>
    </div>
  );
}
