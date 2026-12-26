"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import type { Notebook } from "@/lib/types";

/** Name and note count of one notebook. Notebooks you made can be renamed or deleted (their notes move to Unfiled). */
export function NotebookHeader({ notebook }: { notebook: Notebook }) {
  const router = useRouter();
  const custom = notebook.kind === "custom";
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(notebook.name);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, failure: string) => {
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
  const rename = () =>
    run(async () => {
      await apiFetch(`/notebooks/${notebook.id}`, { method: "PATCH", body: JSON.stringify({ name: name.trim() }) });
      setRenaming(false);
      router.refresh();
    }, "We couldn't rename this notebook (the name may already exist).");
  const remove = () =>
    run(async () => {
      await apiFetch(`/notebooks/${notebook.id}`, { method: "DELETE" });
      router.push("/notes");
    }, "We couldn't delete this notebook.");

  return (
    <header className="flex flex-col gap-2">
      <Link href="/notes" className="text-sm font-semibold text-primary">
        ← All notes
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text">{notebook.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {notebook.noteCount} {notebook.noteCount === 1 ? "note" : "notes"}
          </p>
        </div>
        {custom ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setRenaming(true)}>
              Rename
            </Button>
            <Button variant="danger" onClick={() => setConfirm(true)}>
              Delete notebook
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Modal open={renaming} onClose={() => setRenaming(false)} title="Rename notebook">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void rename();
          }}
        >
          <Field label="Notebook name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              Save
            </Button>
          </div>
        </form>
      </Modal>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete this notebook?">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text">Its notes are not deleted. They move to Unfiled.</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Keep notebook
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void remove()}>
              Delete notebook
            </Button>
          </div>
        </div>
      </Modal>
    </header>
  );
}
