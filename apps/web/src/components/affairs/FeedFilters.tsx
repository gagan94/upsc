"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chips } from "@/components/ui/Chips";
import { Select } from "@/components/ui/Select";
import { SOURCE_OPTIONS, gsLabel } from "@/lib/affairs-format";
import { EXAM_OPTIONS, GS_OPTIONS, affairsQueryString, hasFilters, type AffairsQuery } from "@/lib/affairs-views";

const ALL = "all";

/** Filters live in the URL: every change pushes a new query so reload and back work. */
export function FeedFilters({ query, showDate = false }: { query: AffairsQuery; showDate?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState(query.q ?? "");
  const go = (next: Partial<AffairsQuery>) => router.push(`/current-affairs${affairsQueryString({ ...query, cursor: undefined, ...next })}`);
  const clear = () => router.push(`/current-affairs${query.tab === "today" ? "" : `?tab=${query.tab}`}`);

  return (
    <div className="flex flex-col gap-3">
      <Chips
        label="Source"
        value={query.source ?? ALL}
        options={[{ value: ALL, label: "All sources" }, ...SOURCE_OPTIONS]}
        onChange={(v) => go({ source: v === ALL ? undefined : v })}
      />
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="GS paper"
          value={query.gs ?? ""}
          options={[{ value: "", label: "All papers" }, ...GS_OPTIONS.map((g) => ({ value: g, label: gsLabel(g) }))]}
          onChange={(e) => go({ gs: e.target.value || undefined })}
        />
        <Select
          label="Exam"
          value={query.exam ?? ""}
          options={[{ value: "", label: "Prelims & Mains" }, ...EXAM_OPTIONS.map((x) => ({ value: x, label: x === "prelims" ? "Prelims" : "Mains" }))]}
          onChange={(e) => go({ exam: e.target.value || undefined })}
        />
        <Select
          label="Status"
          value={query.read ?? ""}
          options={[{ value: "", label: "Read & unread" }, { value: "unread", label: "Unread" }, { value: "read", label: "Read" }]}
          onChange={(e) => go({ read: (e.target.value || undefined) as AffairsQuery["read"] })}
        />
        <Select
          label="Sort"
          value={query.sort ?? "newest"}
          options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }]}
          onChange={(e) => go({ sort: e.target.value === "oldest" ? "oldest" : undefined })}
        />
        {showDate ? (
          <label className="flex flex-col gap-1 text-sm font-semibold text-text">
            Date
            <input
              type="date"
              value={query.date ?? ""}
              onChange={(e) => go({ date: e.target.value || undefined })}
              className="rounded-control border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>
        ) : null}
        <form
          role="search"
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: q.trim().length >= 2 ? q.trim() : undefined });
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-semibold text-text">
            Search news
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="rounded-control border border-border bg-surface px-3 py-2 text-sm" />
          </label>
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        {hasFilters(query) ? <Button variant="ghost" onClick={clear}>Clear filters</Button> : null}
      </div>
    </div>
  );
}
