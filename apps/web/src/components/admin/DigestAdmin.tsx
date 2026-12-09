"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { formatPeriod } from "@/lib/affairs-format";
import type { AdminDigestRow } from "@/lib/types";

function isMonday(d: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
}

export function DigestAdmin({ digests: initial }: { digests: AdminDigestRow[] }) {
  const [digests, setDigests] = useState(initial);
  const [week, setWeek] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = async () => setDigests((await apiFetch<{ digests: AdminDigestRow[] }>("/admin/affairs/digests")).digests);
  async function run(fn: () => Promise<unknown>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-semibold text-text">
          Week starting (Monday)
          <input type="date" value={week} onChange={(e) => setWeek(e.target.value)} className="rounded-control border border-border bg-surface px-3 py-2 text-sm font-normal" />
        </label>
        <Button
          loading={busy}
          onClick={() => {
            if (!isMonday(week)) return setError("Pick a Monday.");
            void run(() => apiFetch("/admin/affairs/digests", { method: "POST", body: JSON.stringify({ weekStart: week }) }), "We couldn't generate the digest.");
          }}
        >
          Generate draft
        </Button>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {digests.length === 0 ? <p className="text-sm text-muted">No digests yet</p> : null}
      <ul className="flex flex-col gap-2">
        {digests.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface p-3">
            <span className="font-semibold text-text">{formatPeriod(d.periodStart, d.periodEnd)}</span>
            <span className="text-sm text-muted">{d.articleCount} articles · {d.status === "published" ? "Published" : "Draft"}</span>
            {d.status === "draft" ? (
              <Button size="sm" className="ml-auto" disabled={busy} onClick={() => void run(() => apiFetch(`/admin/affairs/digests/${d.id}/publish`, { method: "POST" }), "We couldn't publish the digest.")}>
                Publish<span className="sr-only"> {formatPeriod(d.periodStart, d.periodEnd)}</span>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
