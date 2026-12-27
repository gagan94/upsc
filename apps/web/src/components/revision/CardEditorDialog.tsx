"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { apiFetch, ApiError } from "@/lib/api";
import { dueLabel, STATE_LABEL } from "@/lib/revision";
import type { CardSourceStatus, RevisionCard } from "@/lib/types";

const MAX = 2000;

/**
 * Make a card, or open one. Opening shows where it came from (and whether that passage has changed or gone), lets the student
 * change the words, and suspend, archive, delete or move the card. Changing the words keeps the schedule.
 */
export function CardEditorDialog({
  open,
  onClose,
  card,
  onSaved,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  card?: RevisionCard;
  /** The card was made or its words saved: the dialog is done. */
  onSaved: (card: RevisionCard) => void;
  /** An action changed the card (suspend, move, update from source) and the dialog stays open; null means it was deleted. */
  onChanged?: (card: RevisionCard | null) => void;
}) {
  const [current, setCurrent] = useState<RevisionCard | undefined>(card);
  const [type, setType] = useState<string>(card?.type ?? "qa");
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [tags, setTags] = useState((card?.tags ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<CardSourceStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moveTo, setMoveTo] = useState("");

  useEffect(() => {
    if (!card?.source) return;
    let live = true;
    apiFetch<CardSourceStatus>(`/revision/cards/${card.id}/source`)
      .then((s) => live && setSource(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [card]);

  const sync = (c: RevisionCard) => {
    setCurrent(c);
    setFront(c.front);
    setBack(c.back);
  };
  const frontError = front.length > MAX ? `Keep this under ${MAX} characters` : null;
  const backError = back.length > MAX ? `Keep this under ${MAX} characters` : null;
  const valid = front.trim() && back.trim() && !frontError && !backError;
  const failed = (e: unknown) => setError(e instanceof ApiError && e.status === 400 ? e.message : "That didn't work. Please try again.");

  const submit = async () => {
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    const body = { front: front.trim(), back: back.trim(), tags: tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10), ...(current ? {} : { type }) };
    try {
      const res = await apiFetch<{ card: RevisionCard }>(current ? `/revision/cards/${current.id}` : "/revision/cards", { method: current ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved(res.card);
    } catch (e) {
      failed(e);
      setBusy(false);
    }
  };

  /** One of the card actions (suspend, archive, move, ...). Stays open and shows the new state. */
  const act = async (path: string, body?: object, close = false) => {
    if (!current || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ card: RevisionCard } | undefined>(`/revision/cards/${current.id}${path}`, { method: path ? "POST" : "DELETE", ...(body ? { body: JSON.stringify(body) } : {}) });
      if (close || !res || !("card" in res)) onChanged?.(null);
      else {
        sync(res.card);
        onChanged?.(res.card);
      }
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (mode: "update" | "keep") => {
    if (!current || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ card: RevisionCard }>(`/revision/cards/${current.id}/refresh-source`, { method: "POST", body: JSON.stringify({ mode }) });
      sync(res.card);
      setSource({ status: "ok", openUrl: source?.openUrl ?? null, current: null });
      onChanged?.(res.card);
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const paused = current?.state === "suspended" || current?.state === "archived";
  return (
    <Modal open={open} onClose={onClose} title={current ? "Edit card" : "New card"}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {current ? (
          <p className="text-xs text-muted">
            {[STATE_LABEL[current.state], current.state === "suspended" || current.state === "archived" ? null : dueLabel(current.dueAt), current.isSample ? "Sample" : null].filter(Boolean).join(" · ")}
          </p>
        ) : (
          <Select
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            options={[
              { value: "qa", label: "Question and answer" },
              { value: "cloze", label: "Fill the blank" },
            ]}
          />
        )}

        {current?.source ? (
          <div className="rounded-control border border-border bg-bg p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">From</p>
            <p className="text-text">{current.source.label}</p>
            {source?.status === "unavailable" ? (
              <p role="status" className="mt-2 font-semibold text-text">
                Source unavailable. This card keeps the text it was made from.
              </p>
            ) : null}
            {source?.status === "changed" ? (
              <div role="status" className="mt-2 flex flex-col gap-2">
                <p className="font-semibold text-text">The source has changed since this card was made.</p>
                {source.current ? <p className="line-clamp-3 text-muted">Now: {source.current.text}</p> : null}
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy} onClick={() => void refresh("update")}>
                    Update card from source
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void refresh("keep")}>
                    Keep as is
                  </Button>
                </div>
              </div>
            ) : null}
            {source?.openUrl && source.status !== "unavailable" ? (
              <Link href={source.openUrl} className="mt-2 inline-block font-semibold text-primary">
                Open source
              </Link>
            ) : null}
          </div>
        ) : null}

        <Field multiline rows={3} label={type === "cloze" ? "Sentence with a blank" : "Question"} hint={type === "cloze" ? "Write _____ where the answer goes." : undefined} value={front} error={frontError} onChange={(e) => setFront(e.target.value)} />
        <Field multiline rows={3} label="Answer" value={back} error={backError} onChange={(e) => setBack(e.target.value)} />
        <Field label="Tags" hint="Separate with commas" value={tags} onChange={(e) => setTags(e.target.value)} />
        {error ? <Banner tone="error">{error}</Banner> : null}

        {current ? (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(paused && current.state === "suspended" ? "/unsuspend" : "/suspend")}>
                {current.state === "suspended" ? "Resume card" : "Pause card"}
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(current.state === "archived" ? "/unarchive" : "/archive")}>
                {current.state === "archived" ? "Unarchive" : "Archive"}
              </Button>
              {confirmDelete ? (
                <>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void act("", undefined, true)}>
                    Yes, delete
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
              )}
            </div>
            {!paused ? (
              <div className="flex items-end gap-2">
                <Field label="Show again on" type="date" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} />
                <Button size="sm" variant="secondary" disabled={busy || !moveTo} onClick={() => void act("/reschedule", { date: moveTo })}>
                  Move
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {current ? "Close" : "Cancel"}
          </Button>
          <Button type="submit" loading={busy} disabled={!valid}>
            {current ? "Save card" : "Add card"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
