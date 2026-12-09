"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import type { ArticleCard, ArticleDetail } from "@/lib/types";

/** Beside the list (below it on phones): the article's brief and exam angles without leaving the feed. */
export function QuickOverview({ article, onClose }: { article: ArticleCard; onClose: () => void }) {
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setDetail(null);
    setFailed(false);
    apiFetch<{ article: ArticleDetail }>(`/affairs/articles/${article.id}`)
      .then((r) => live && setDetail(r.article))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [article.id]);

  return (
    <aside aria-label="Quick overview" className="rounded-card border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-bold text-text">Quick overview</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>Close<span className="sr-only"> quick overview</span></Button>
      </div>
      <p className="mt-1 text-sm font-semibold text-text">{article.title}</p>
      {failed ? <Banner tone="error" className="mt-2">We couldn&apos;t load the overview.</Banner> : null}
      {!detail && !failed ? <p className="mt-2 text-sm text-muted">Loading…</p> : null}
      {detail ? (
        <div className="mt-2 space-y-3 text-sm text-text">
          <section>
            <h3 className="font-semibold">In brief</h3>
            <p>{detail.analysis.overview || detail.brief}</p>
          </section>
          <section>
            <h3 className="font-semibold">UPSC connection</h3>
            {detail.analysis.prelimsPoints.length ? (
              <>
                <h4 className="text-xs font-semibold uppercase text-muted">Prelims points</h4>
                <ul className="list-disc pl-5">{detail.analysis.prelimsPoints.map((p) => <li key={p}>{p}</li>)}</ul>
              </>
            ) : null}
            {detail.analysis.mainsAngles.length ? (
              <>
                <h4 className="mt-2 text-xs font-semibold uppercase text-muted">Mains angles</h4>
                <ul className="list-disc pl-5">{detail.analysis.mainsAngles.map((p) => <li key={p}>{p}</li>)}</ul>
              </>
            ) : null}
          </section>
          <Link href={`/current-affairs/${article.id}`} className="inline-block rounded-control bg-primary px-3 py-1.5 text-sm font-semibold text-primary-text">
            Read full article
          </Link>
        </div>
      ) : null}
    </aside>
  );
}
