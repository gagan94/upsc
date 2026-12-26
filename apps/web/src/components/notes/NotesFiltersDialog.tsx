"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import type { NotesQuery } from "@/lib/notes-views";
import type { Notebook } from "@/lib/types";

/** Filters for the notes list: notebook, subject, tag and "has saved passages". Applying builds the next query. */
export function NotesFiltersDialog({
  open,
  onClose,
  notebooks,
  query,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  notebooks: Notebook[];
  query: NotesQuery;
  onApply: (next: NotesQuery) => void;
}) {
  const [notebook, setNotebook] = useState(query.notebook ?? "");
  const [subject, setSubject] = useState(query.subject ?? "");
  const [tag, setTag] = useState(query.tag ?? "");
  const [hasSources, setHasSources] = useState(Boolean(query.hasSources));
  const subjects = notebooks.filter((n) => n.syllabusNodeId);

  return (
    <Modal open={open} onClose={onClose} title="Filter notes">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onApply({
            ...query,
            notebook: notebook || undefined,
            subject: subject || undefined,
            topic: subject === (query.subject ?? "") ? query.topic : undefined,
            tag: tag.trim() || undefined,
            hasSources: hasSources || undefined,
            cursor: undefined,
          });
          onClose();
        }}
      >
        <Select label="Notebook" value={notebook} onChange={(e) => setNotebook(e.target.value)} options={[{ value: "", label: "All notebooks" }, ...notebooks.map((n) => ({ value: n.id, label: n.name }))]} />
        <Select
          label="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          options={[{ value: "", label: "All subjects" }, ...subjects.map((n) => ({ value: n.syllabusNodeId as string, label: n.name }))]}
        />
        <Field label="Tag" value={tag} maxLength={30} onChange={(e) => setTag(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={hasSources} onChange={(e) => setHasSources(e.target.checked)} />
          Only notes with saved passages from lessons
        </label>
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setNotebook("");
              setSubject("");
              setTag("");
              setHasSources(false);
            }}
          >
            Reset
          </Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </form>
    </Modal>
  );
}
