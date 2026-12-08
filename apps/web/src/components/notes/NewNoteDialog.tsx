"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { apiFetch } from "@/lib/api";
import type { Notebook } from "@/lib/types";

export function NewNoteDialog({ open, onClose, notebooks, defaultNotebookId }: { open: boolean; onClose: () => void; notebooks: Notebook[]; defaultNotebookId?: string }) {
  const router = useRouter();
  const unfiled = notebooks.find((n) => n.name === "Unfiled")?.id ?? notebooks[0]?.id ?? "";
  const [title, setTitle] = useState("");
  const [notebookId, setNotebookId] = useState(defaultNotebookId ?? unfiled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { note } = await apiFetch<{ note: { id: string } }>("/notes", {
        method: "POST",
        body: JSON.stringify({ ...(title.trim() ? { title: title.trim() } : {}), ...(notebookId ? { notebookId } : {}) }),
      });
      router.push(`/notes/${note.id}`);
    } catch {
      setError("We couldn't create the note. Please try again.");
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New note">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Title" value={title} maxLength={200} placeholder="Untitled note" onChange={(e) => setTitle(e.target.value)} />
        <Select label="Notebook" value={notebookId} onChange={(e) => setNotebookId(e.target.value)} options={notebooks.map((n) => ({ value: n.id, label: n.name }))} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create note
          </Button>
        </div>
      </form>
    </Modal>
  );
}
