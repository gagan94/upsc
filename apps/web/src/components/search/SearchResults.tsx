"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Tabs, tabId, tabPanelId } from "@/components/ui/Tabs";
import { ApiError, apiFetch } from "@/lib/api";
import {
  MIN_QUERY,
  SEARCH_TABS,
  searchApiPath,
  searchPagePath,
  tabCount,
  usableQuery,
  type SearchType,
} from "@/lib/search-format";
import type { SearchResponse, SearchResult, SubjectCount } from "@/lib/types";
import { EmptySearch } from "./EmptySearch";
import { ResultRow } from "./ResultRow";

const PREFIX = "search";

export function SearchResults({
  initialQuery,
  initialType,
  initialSubject,
  onAskAi,
}: {
  initialQuery: string;
  initialType: SearchType;
  initialSubject?: string;
  onAskAi: (q: string) => void;
}) {
  const router = useRouter();
  const [input, setInput] = useState(initialQuery);
  const [query, setQuery] = useState(usableQuery(initialQuery));
  const [type, setType] = useState<SearchType>(initialType);
  const [subject, setSubject] = useState<string | undefined>(initialSubject);
  const [subjects, setSubjects] = useState<SubjectCount[]>([]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [counts, setCounts] = useState<SearchResponse["counts"] | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!query) {
      setResults([]);
      setCounts(null);
      setDone(false);
      return;
    }
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    apiFetch<SearchResponse>(searchApiPath(query, type, undefined, { subject }))
      .then((r) => {
        if (mine !== seq.current) return;
        setResults(r.results);
        setCounts(r.counts);
        // Keep the full subject list while one is chosen, so the chips stay available to switch.
        setSubjects((cur) => (subject && cur.length ? cur : (r.subjects ?? [])));
        setSuggestions(r.suggestions);
        setCursor(r.nextCursor);
        setDone(true);
      })
      .catch((e) => {
        if (mine !== seq.current) return;
        setError(
          e instanceof ApiError && e.status === 400
            ? null
            : "We couldn't search right now. Please try again.",
        );
        setResults([]);
        setDone(true);
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
  }, [query, type, subject]);

  function run(q: string, t: SearchType = type, s: string | null = subject ?? null) {
    const changedQuery = usableQuery(q) !== query;
    setInput(q);
    setQuery(usableQuery(q));
    setType(t);
    setSubject(s ?? undefined);
    if (changedQuery) setSubjects([]);
    router.replace(searchPagePath(q.trim(), t, { subject: s ?? undefined }));
  }

  async function more() {
    if (!cursor) return;
    try {
      const r = await apiFetch<SearchResponse>(
        searchApiPath(query, type, cursor, { subject }),
      );
      setResults((cur) => [...cur, ...r.results]);
      setCursor(r.nextCursor);
    } catch {
      setError("We couldn't load more results.");
    }
  }

  const tooShort = input.trim().length < MIN_QUERY || !query;
  const tabs = SEARCH_TABS.map((t) => {
    const n = tabCount(counts, t.id);
    return { id: t.id, label: n === null ? t.label : `${t.label} (${n})` };
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-text">Search</h1>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          run(input);
        }}
        className="flex gap-2"
      >
        <input
          type="search"
          aria-label="Search query"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search lessons, notes, questions"
          className="min-w-0 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-sm text-text"
        />
        <Button type="submit">Search</Button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          label="Result types"
          tabs={tabs}
          value={type}
          onChange={(t) => run(input, t as SearchType)}
          idPrefix={PREFIX}
        />
        {["News", "Forum"].map((n) => (
          <button
            key={n}
            type="button"
            disabled
            title="Coming soon"
            className="cursor-not-allowed px-3 py-2 text-sm font-semibold text-muted opacity-60"
          >
            {n} <span className="text-[11px]">Coming soon</span>
          </button>
        ))}
      </div>
      {subjects.length > 0 && type !== "questions" ? (
        <div role="group" aria-label="Filter by subject" className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={!subject}
            onClick={() => run(input, type, null)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${!subject ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
          >
            All subjects
          </button>
          {subjects.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={subject === s.id}
              onClick={() => run(input, type, s.id)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${subject === s.id ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
            >
              {s.title} ({s.count})
            </button>
          ))}
        </div>
      ) : null}
      <div
        role="tabpanel"
        id={tabPanelId(PREFIX, type)}
        aria-labelledby={tabId(PREFIX, type)}
        aria-busy={loading}
        className="flex flex-col gap-3"
      >
        {tooShort ? (
          <p className="text-sm text-muted">
            Type at least {MIN_QUERY} characters to search.
          </p>
        ) : error ? (
          <Banner tone="error">{error}</Banner>
        ) : loading && results.length === 0 ? (
          <p className="text-sm text-muted" role="status">
            Searching…
          </p>
        ) : done && results.length === 0 ? (
          <EmptySearch
            query={query}
            suggestions={suggestions}
            onSuggestion={(s) => run(s)}
            onAskAi={onAskAi}
          />
        ) : (
          <>
            <ul className="flex flex-col gap-2" aria-label="Search results">
              {results.map((r) => (
                <ResultRow key={`${r.type}-${r.id}`} result={r} />
              ))}
            </ul>
            {cursor ? (
              <Button variant="secondary" onClick={() => void more()}>
                Show more
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
