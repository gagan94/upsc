"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { apiFetch, ApiError } from "@/lib/api";
import { CARD_TYPE_LABEL, plural } from "@/lib/revision";
import type { CardDraft, RevisionCard } from "@/lib/types";

export interface RevisionSource {
  type: RevisionCard["source"] extends infer S ? (S extends { type: infer T } ? T : never) : never;
  id: string;
  blockId?: string;
}
export interface SourceChoice {
  label: string;
  source: RevisionSource;
}

type Proposal = { source: { label: string; text: string }; drafts: CardDraft[] };

const messageFor = (e: unknown): string => {
  if (e instanceof ApiError) {
    if (e.code === "empty_source") return "This section has no text yet. Write something first.";
    if (e.status === 402) return "This lesson isn't part of your plan.";
    if (e.status === 404) return "We couldn't find that anymore.";
    if (e.code === "limit_reached") return e.message;
  }
  return "Something went wrong. Please try again.";
};

/**
 * Suggests cards for a note section, a saved passage or a lesson paragraph. Nothing is scheduled until the student
 * picks the cards they want (and may change the words) and confirms.
 */
export function AddToRevisionDialog({ open, onClose, choices }: { open: boolean; onClose: () => void; choices: SourceChoice[] }) {
  const [index, setIndex] = useState(0);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, { front: string; back: string }>>({});
  const [startToday, setStartToday] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; existing: number } | null>(null);
  const choice = choices[index];

  useEffect(() => {
    if (!open || !choice) return;
    let live = true;
    setLoading(true);
    setError(null);
    setProposal(null);
    apiFetch<Proposal>("/revision/from-source", { method: "POST", body: JSON.stringify(choice.source) })
      .then((p) => {
        if (!live) return;
        setProposal(p);
        setPicked(Object.fromEntries(p.drafts.map((d) => [d.key, !d.existingCardId])));
        setEdits(Object.fromEntries(p.drafts.map((d) => [d.key, { front: d.front, back: d.back }])));
      })
      .catch((e) => live && setError(messageFor(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [open, choice]);

  const chosen = proposal?.drafts.filter((d) => picked[d.key] && !d.existingCardId) ?? [];

  const confirm = async () => {
    if (!choice || !chosen.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        source: choice.source,
        drafts: chosen.map((d) => {
          const e = edits[d.key];
          return { key: d.key, ...(e.front !== d.front ? { front: e.front } : {}), ...(e.back !== d.back ? { back: e.back } : {}) };
        }),
        ...(startToday ? { startDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()) } : {}),
      };
      const r = await apiFetch<{ created: unknown[]; existing: unknown[] }>("/revision/cards/confirm", { method: "POST", body: JSON.stringify(body) });
      setResult({ created: r.created.length, existing: r.existing.length });
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add to revision">
      {result ? (
        <div className="flex flex-col gap-3">
          <p className="text-base font-semibold text-text">{result.created ? `${plural(result.created, "card")} saved` : "Nothing new to add"}</p>
          <p className="text-sm text-muted">{result.created ? "They start tomorrow, so you have time to forget a little." : "These are already in your revision."}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Link href="/revision" className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
              Open Revision
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {choices.length > 1 ? <Select label="Add cards from" value={String(index)} onChange={(e) => setIndex(Number(e.target.value))} options={choices.map((c, i) => ({ value: String(i), label: c.label }))} /> : null}
          {loading ? <p className="text-sm text-muted">Finding cards…</p> : null}
          {proposal ? (
            <>
              <p className="text-sm text-muted">Pick the cards you want. You can change the words.</p>
              <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
                {proposal.drafts.map((d) => (
                  <li key={d.key} className="rounded-card border border-border p-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-text">
                      <input type="checkbox" checked={!!picked[d.key] && !d.existingCardId} disabled={!!d.existingCardId} onChange={(e) => setPicked((p) => ({ ...p, [d.key]: e.target.checked }))} />
                      {CARD_TYPE_LABEL[d.type]}
                      {d.existingCardId ? <span className="text-xs font-normal text-muted">Already a card</span> : null}
                    </label>
                    {picked[d.key] && !d.existingCardId ? (
                      <div className="mt-2 flex flex-col gap-2">
                        <textarea aria-label={`Front of ${CARD_TYPE_LABEL[d.type]} card`} rows={2} maxLength={2000} value={edits[d.key]?.front ?? ""} onChange={(e) => setEdits((s) => ({ ...s, [d.key]: { ...s[d.key], front: e.target.value } }))} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text" />
                        <textarea aria-label={`Back of ${CARD_TYPE_LABEL[d.type]} card`} rows={3} maxLength={2000} value={edits[d.key]?.back ?? ""} onChange={(e) => setEdits((s) => ({ ...s, [d.key]: { ...s[d.key], back: e.target.value } }))} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text" />
                      </div>
                    ) : (
                      <p className="mt-1 line-clamp-2 text-sm text-muted">{d.front}</p>
                    )}
                  </li>
                ))}
              </ul>
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" checked={startToday} onChange={(e) => setStartToday(e.target.checked)} />
                Start today instead of tomorrow
              </label>
            </>
          ) : null}
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!chosen.length || edits === null || chosen.some((d) => !edits[d.key]?.front.trim() || !edits[d.key]?.back.trim())} onClick={confirm}>
              {chosen.length ? `Save ${plural(chosen.length, "card")}` : "Save cards"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
