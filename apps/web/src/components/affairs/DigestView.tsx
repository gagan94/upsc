"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { apiFetch } from "@/lib/api";
import { formatPeriod } from "@/lib/affairs-format";
import type { ArticleCard as Card, DigestView as Digest } from "@/lib/types";
import { ArticleCard } from "./ArticleCard";
import { QuickOverview } from "./QuickOverview";

/** One weekly digest: articles grouped under their GS paper headings. */
export function DigestView({ data }: { data: Digest }) {
  const [groups, setGroups] = useState(data.groups);
  const [preview, setPreview] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(a: Card) {
    const next = !a.bookmarked;
    const set = (v: boolean) => setGroups((cur) => cur.map((g) => ({ ...g, articles: g.articles.map((x) => (x.id === a.id ? { ...x, bookmarked: v } : x)) })));
    set(next);
    setError(null);
    try {
      await apiFetch(`/affairs/articles/${a.id}/${next ? "bookmark" : "unbookmark"}`, { method: "POST" });
    } catch {
      set(!next);
      setError("We couldn't update your bookmark. Please try again.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/current-affairs?tab=digests" className="text-sm font-semibold text-primary underline">← All digests</Link>
      <h1 className="text-2xl font-bold text-text">Weekly digest · {formatPeriod(data.digest.periodStart, data.digest.periodEnd)}</h1>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {groups.length === 0 ? <p className="text-muted">This digest has no articles.</p> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`g-${g.key}`} className="flex flex-col gap-3">
              <h2 id={`g-${g.key}`} className="text-lg font-bold text-text">{g.title}</h2>
              {g.articles.map((a) => (
                <ArticleCard key={a.id} article={a} onToggleBookmark={toggle} onPreview={setPreview} previewing={preview?.id === a.id} />
              ))}
            </section>
          ))}
        </div>
        {preview ? <div className="lg:sticky lg:top-4 lg:self-start"><QuickOverview article={preview} onClose={() => setPreview(null)} /></div> : null}
      </div>
    </div>
  );
}
