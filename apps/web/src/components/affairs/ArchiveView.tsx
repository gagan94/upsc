"use client";

import { useRouter } from "next/navigation";
import { monthRange } from "@/lib/affairs-format";
import { affairsQueryString, type AffairsQuery } from "@/lib/affairs-views";
import type { FeedResponse } from "@/lib/types";
import { FeedList } from "./FeedList";

/** Archive = month picker (URL-driven, so the server re-requests) + cards grouped by IST date. */
export function ArchiveView({ initial, query }: { initial: FeedResponse; query: AffairsQuery }) {
  const router = useRouter();
  const month = query.from && query.to && query.from.slice(0, 7) === query.to.slice(0, 7) ? query.from.slice(0, 7) : "";
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-semibold text-text">
        Month
        <input
          type="month"
          value={month}
          onChange={(e) => {
            const r = monthRange(e.target.value);
            router.push(`/current-affairs${affairsQueryString({ ...query, from: r?.from, to: r?.to, cursor: undefined })}`);
          }}
          className="w-48 rounded-control border border-border bg-surface px-3 py-2 text-sm"
        />
      </label>
      {!month ? <p className="text-sm text-muted">Showing the last 30 days.</p> : null}
      <FeedList initial={initial} query={query} groupByDay />
    </div>
  );
}
