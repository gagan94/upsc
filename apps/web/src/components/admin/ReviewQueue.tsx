"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { formatArticleDate, sourceLabel } from "@/lib/affairs-format";
import type { AdminArticleItem, SyllabusNode } from "@/lib/types";
import { MappingEditor } from "./MappingEditor";

export function ReviewQueue({ items: initial, nodes }: { items: AdminArticleItem[]; nodes: SyllabusNode[] }) {
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState<string | null>(null);
  const [retracting, setRetracting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const drop = (id: string) => {
    setItems((cur) => cur.filter((i) => i.id !== id));
    setOpen(null);
    setRetracting(null);
  };

  async function retract(id: string) {
    if (!reason.trim()) return setError("Give a reason for retracting.");
    setError(null);
    try {
      await apiFetch(`/admin/affairs/articles/${id}`, { method: "PATCH", body: JSON.stringify({ status: "retracted", retractReason: reason.trim() }) });
      setReason("");
      drop(id);
    } catch {
      setError("We couldn't retract this article. Please try again.");
    }
  }

  if (items.length === 0) return <p className="mt-4 text-sm text-muted">Nothing needs review</p>;
  return (
    <div className="mt-4 flex flex-col gap-3">
      {error ? <Banner tone="error">{error}</Banner> : null}
      <ul className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.id} className="rounded-card border border-border bg-surface p-4">
            <p className="text-xs text-muted">{sourceLabel(i.source)} · {formatArticleDate(i.publishedAt)}{i.isSample ? " · Sample" : ""}</p>
            <p className="font-semibold text-text">{i.title}</p>
            <p className="mt-1 text-sm text-muted">
              Current mapping: {i.mapping.length ? i.mapping.map((m) => `${m.title} (${Math.round(m.confidence * 100)}%)`).join(", ") : "none"}
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="secondary" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>Edit mapping<span className="sr-only">: {i.title}</span></Button>
              <Button size="sm" variant="danger" onClick={() => { setRetracting(retracting === i.id ? null : i.id); setError(null); }}>Retract<span className="sr-only">: {i.title}</span></Button>
            </div>
            {open === i.id ? <MappingEditor item={i} nodes={nodes} onSaved={drop} /> : null}
            {retracting === i.id ? (
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                <label className="flex flex-col gap-1 text-sm font-semibold text-text">
                  Reason for retracting
                  <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
                </label>
                <div><Button variant="danger" size="sm" onClick={() => retract(i.id)}>Confirm retract</Button></div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
