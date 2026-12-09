"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Chips } from "@/components/ui/Chips";
import { apiFetch } from "@/lib/api";
import type { AdminArticleItem, SyllabusNode } from "@/lib/types";

/** Editor for one article's syllabus mapping, exam use and verification. Saving publishes a needs-review article. */
export function MappingEditor({ item, nodes, onSaved }: { item: AdminArticleItem; nodes: SyllabusNode[]; onSaved: (id: string) => void }) {
  const [selected, setSelected] = useState<string[]>(item.mapping.map((m) => m.nodeId));
  const [exam, setExam] = useState<string[]>(["prelims", "mains"]);
  const [verified, setVerified] = useState(item.verificationStatus === "verified");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (selected.length === 0) return setError("Pick at least one syllabus node.");
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/affairs/articles/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ syllabusNodeIds: selected, examUse: exam, verificationStatus: verified ? "verified" : "pending" }),
      });
      onSaved(item.id);
    } catch {
      setError("We couldn't save the mapping. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
      <label className="flex flex-col gap-1 text-sm font-semibold text-text">
        Syllabus nodes (up to 5)
        <select
          multiple
          size={6}
          value={selected}
          onChange={(e) => setSelected(Array.from(e.target.selectedOptions, (o) => o.value).slice(0, 5))}
          className="rounded-control border border-border bg-surface px-2 py-1 text-sm font-normal"
        >
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>{n.title} · {n.paper}</option>
          ))}
        </select>
      </label>
      <Chips multiple label="Exam use" value={exam} onChange={setExam} options={[{ value: "prelims", label: "Prelims" }, { value: "mains", label: "Mains" }]} />
      <label className="flex items-center gap-2 text-sm text-text">
        <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} /> Verified
      </label>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div><Button loading={busy} onClick={save}>Save mapping</Button></div>
    </div>
  );
}
