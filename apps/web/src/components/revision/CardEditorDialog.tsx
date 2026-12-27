"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { apiFetch, ApiError } from "@/lib/api";
import type { RevisionCard } from "@/lib/types";

const MAX = 2000;

/** Make a card, or edit one. Editing keeps the schedule; only the words change. */
export function CardEditorDialog({ open, onClose, card, onSaved }: { open: boolean; onClose: () => void; card?: RevisionCard; onSaved: (card: RevisionCard) => void }) {
  const [type, setType] = useState<string>(card?.type ?? "qa");
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [tags, setTags] = useState((card?.tags ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const frontError = front.trim() ? (front.length > MAX ? `Keep this under ${MAX} characters` : null) : null;
  const backError = back.trim() ? (back.length > MAX ? `Keep this under ${MAX} characters` : null) : null;
  const valid = front.trim() && back.trim() && !frontError && !backError;

  const submit = async () => {
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    const body = { front: front.trim(), back: back.trim(), tags: tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10), ...(card ? {} : { type }) };
    try {
      const res = await apiFetch<{ card: RevisionCard }>(card ? `/revision/cards/${card.id}` : "/revision/cards", { method: card ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved(res.card);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 400 ? e.message : "We couldn't save the card. Please try again.");
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={card ? "Edit card" : "New card"}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!card ? (
          <Select
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            options={[
              { value: "qa", label: "Question and answer" },
              { value: "cloze", label: "Fill the blank" },
            ]}
          />
        ) : null}
        <Field multiline rows={3} label={type === "cloze" ? "Sentence with a blank" : "Question"} hint={type === "cloze" ? "Write _____ where the answer goes." : undefined} value={front} error={frontError} onChange={(e) => setFront(e.target.value)} />
        <Field multiline rows={3} label="Answer" value={back} error={backError} onChange={(e) => setBack(e.target.value)} />
        <Field label="Tags" hint="Separate with commas" value={tags} onChange={(e) => setTags(e.target.value)} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!valid}>
            {card ? "Save card" : "Add card"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
