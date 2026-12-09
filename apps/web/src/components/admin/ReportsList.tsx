"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import type { AdminArticleReport } from "@/lib/types";

export function ReportsList({ reports: initial }: { reports: AdminArticleReport[] }) {
  const [reports, setReports] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  async function resolve(id: string) {
    setError(null);
    try {
      await apiFetch(`/admin/affairs/reports/${id}/resolve`, { method: "POST" });
      setReports((cur) => cur.filter((r) => r.id !== id));
    } catch {
      setError("We couldn't resolve this report. Please try again.");
    }
  }
  if (reports.length === 0 && !error) return <p className="mt-4 text-sm text-muted">No open reports</p>;
  return (
    <div className="mt-4 flex flex-col gap-3">
      {error ? <Banner tone="error">{error}</Banner> : null}
      <ul className="flex flex-col gap-3">
        {reports.map((r) => (
          <li key={r.id} className="rounded-card border border-border bg-surface p-4">
            <p className="text-xs font-semibold text-muted">{r.kind === "mapping" ? "Incorrect mapping" : "Error"}</p>
            <Link href={`/current-affairs/${r.articleId}`} className="font-semibold text-primary underline">{r.title}</Link>
            <p className="mt-1 text-sm text-text">{r.message}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => resolve(r.id)}>Resolve<span className="sr-only">: {r.title}</span></Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
