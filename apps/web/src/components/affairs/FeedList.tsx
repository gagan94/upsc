"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { formatArticleDate, formatDayHeading, istDay } from "@/lib/affairs-format";
import { feedApiPath, hasFilters, type AffairsQuery } from "@/lib/affairs-views";
import type { ArticleCard as Card, FeedResponse } from "@/lib/types";
import { ArticleCard } from "./ArticleCard";
import { QuickOverview } from "./QuickOverview";

const EMPTY: Record<string, { title: string; hint: string }> = {
  today: { title: "No articles for this day yet", hint: "Check back later or browse the archive." },
  saved: { title: "Bookmark articles to find them here", hint: "Use Save on any article card." },
  archive: { title: "No articles in this range", hint: "Try a different date or clear the filters." },
};

/** Cards for one feed query: optimistic bookmark, quick-overview panel, "Load more". */
export function FeedList({ initial, query, groupByDay = false }: { initial: FeedResponse; query: AffairsQuery; groupByDay?: boolean }) {
  const [articles, setArticles] = useState(initial.articles);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [preview, setPreview] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function toggle(a: Card) {
    const next = !a.bookmarked;
    const set = (v: boolean) => setArticles((cur) => cur.map((x) => (x.id === a.id ? { ...x, bookmarked: v } : x)));
    set(next);
    setError(null);
    try {
      await apiFetch(`/affairs/articles/${a.id}/${next ? "bookmark" : "unbookmark"}`, { method: "POST" });
    } catch {
      set(!next);
      setError("We couldn't update your bookmark. Please try again.");
    }
  }

  async function more() {
    if (!cursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch<FeedResponse>(feedApiPath({ ...query, cursor }));
      setArticles((cur) => [...cur, ...r.articles]);
      setCursor(r.nextCursor);
    } catch {
      setError("We couldn't load more articles.");
    } finally {
      setLoading(false);
    }
  }

  const empty = EMPTY[query.tab] ?? EMPTY.today;
  return (
    <div className="flex flex-col gap-3">
      {initial.fellBack && initial.date ? (
        <Banner tone="info">No articles yet for {query.date ? formatArticleDate(`${query.date}T00:00:00+05:30`) : "today"} — showing {formatArticleDate(`${initial.date}T00:00:00+05:30`)}.</Banner>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {articles.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-8 text-center">
          <p className="font-semibold text-text">{hasFilters(query) ? "No articles match these filters" : empty.title}</p>
          <p className="mt-1 text-sm text-muted">{hasFilters(query) ? "Try clearing a filter." : empty.hint}</p>
          {query.tab !== "today" ? <Link href="/current-affairs" className="mt-3 inline-block font-semibold text-primary underline">Go to Today</Link> : null}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-3">
            {articles.map((a, i) => (
              <div key={a.id} className="flex flex-col gap-2">
                {groupByDay && (i === 0 || istDay(articles[i - 1].publishedAt) !== istDay(a.publishedAt)) ? (
                  <h2 className="mt-2 text-sm font-bold uppercase tracking-wide text-muted">{formatDayHeading(istDay(a.publishedAt))}</h2>
                ) : null}
                <ArticleCard article={a} onToggleBookmark={toggle} onPreview={setPreview} previewing={preview?.id === a.id} />
              </div>
            ))}
            {cursor ? (
              <Button variant="secondary" loading={loading} onClick={more} className="self-center">Load more</Button>
            ) : null}
          </div>
          {preview ? (
            <div className="lg:sticky lg:top-4 lg:self-start">
              <QuickOverview article={preview} onClose={() => setPreview(null)} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
