"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { buildMentorsQuery, EMPTY_FILTERS, optionsFromCards, type MentorFilters as Filters } from "@/lib/mentor-directory";
import type { MentorCard as Card } from "@/lib/types";
import { MentorCard } from "./MentorCard";
import { MentorFilters } from "./MentorFilters";

interface Page {
  mentors: Card[];
  nextCursor: string | null;
}

export function MentorDirectory() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [cards, setCards] = useState<Card[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [known, setKnown] = useState<{ expertise: string[]; languages: string[] }>({ expertise: [], languages: [] });
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const seq = useRef(0);

  const remember = (list: Card[]) =>
    setKnown((k) => {
      const o = optionsFromCards(list);
      return { expertise: [...new Set([...k.expertise, ...o.expertise])].sort((a, b) => a.localeCompare(b)), languages: [...new Set([...k.languages, ...o.languages])].sort((a, b) => a.localeCompare(b)) };
    });

  const load = useCallback(async (f: Filters) => {
    const mine = ++seq.current;
    setLoading(true);
    setError(false);
    setMoreError(false);
    setMoreLoading(false);
    try {
      const page = await apiFetch<Page>(buildMentorsQuery(f));
      if (mine !== seq.current) return;
      setCards(page.mentors);
      setCursor(page.nextCursor);
      remember(page.mentors);
    } catch {
      if (mine === seq.current) setError(true);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  const more = async () => {
    const mine = seq.current;
    setMoreLoading(true);
    setMoreError(false);
    try {
      const page = await apiFetch<Page>(buildMentorsQuery(filters, cursor));
      if (mine !== seq.current) return;
      setCards((c) => [...c, ...page.mentors]);
      setCursor(page.nextCursor);
      remember(page.mentors);
    } catch {
      if (mine === seq.current) setMoreError(true);
    } finally {
      if (mine === seq.current) setMoreLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <MentorFilters value={filters} onChange={setFilters} expertiseOptions={known.expertise} languageOptions={known.languages} />
      {error ? (
        <Banner tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>We couldn&apos;t load mentors.</span>
            <Button variant="secondary" size="sm" onClick={() => void load(filters)}>
              Try again
            </Button>
          </div>
        </Banner>
      ) : loading ? (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Loading mentors">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-8 text-center text-sm text-muted">No mentors match your filters.</div>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="Mentors">
            {cards.map((m) => (
              <MentorCard key={m.id} mentor={m} />
            ))}
          </ul>
          {moreError ? (
            <Banner tone="error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>We couldn&apos;t load more mentors.</span>
                <Button variant="secondary" size="sm" onClick={() => void more()}>
                  Try again
                </Button>
              </div>
            </Banner>
          ) : cursor ? (
            <div className="text-center">
              <Button variant="secondary" loading={moreLoading} onClick={() => void more()}>
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
