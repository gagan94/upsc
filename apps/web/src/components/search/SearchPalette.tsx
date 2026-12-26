"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { HighlightedSnippet } from "@/components/notes/HighlightedSnippet";
import { apiFetch } from "@/lib/api";
import { breadcrumbLine } from "@/lib/notes-views";
import {
  MIN_QUERY,
  TYPE_LABEL,
  searchApiPath,
  searchPagePath,
  usableQuery,
} from "@/lib/search-format";
import type { SearchResponse, SearchResult } from "@/lib/types";
import { RecentSearches } from "./RecentSearches";

const DEBOUNCE_MS = 250;

export function SearchPalette({
  open,
  onClose,
  onAskAi,
}: {
  open: boolean;
  onClose: () => void;
  onAskAi: (q: string) => void;
}) {
  const router = useRouter();
  const uid = useId();
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">(
    "idle",
  );
  const seq = useRef(0);

  // Reset and load recent searches each time it opens.
  useEffect(() => {
    if (!open) return;
    setQ("");
    setResults([]);
    setActive(-1);
    setState("idle");
    inputRef.current?.focus();
    apiFetch<{ recent: string[] }>("/search/recent")
      .then((r) => setRecent(r.recent))
      .catch(() => setRecent([]));
  }, [open]);

  // Debounced search.
  useEffect(() => {
    if (!open) return;
    const term = usableQuery(q);
    const mine = ++seq.current;
    if (!term) {
      setResults([]);
      setState("idle");
      return;
    }
    setState("loading");
    const t = setTimeout(() => {
      apiFetch<SearchResponse>(searchApiPath(term, "all"))
        .then((r) => {
          if (mine !== seq.current) return;
          setResults(r.results);
          setActive(r.results.length > 0 ? 0 : -1);
          setState("done");
        })
        .catch(() => {
          if (mine !== seq.current) return;
          setResults([]);
          setState("error");
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q, open]);

  if (!open) return null;

  const term = usableQuery(q);
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  const seeAll = () => go(searchPagePath(term || q.trim()));
  const optionId = (i: number) => `${uid}-opt-${i}`;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown" && results.length > 0) {
      e.preventDefault();
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length > 0) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? results.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && results[active]) go(results[active].hits?.[0]?.href ?? results[active].href);
      else if (term) seeAll();
    }
  }

  async function clearRecent() {
    setRecent([]);
    try {
      await apiFetch("/search/recent", { method: "DELETE" });
    } catch {
      /* the list is already hidden; nothing else to do */
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[10vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={onKeyDown}
        className="flex max-h-[80vh] w-full max-w-xl flex-col gap-3 overflow-auto rounded-card border border-border bg-surface p-4 shadow-lg"
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search lessons, notes, questions"
          className="w-full rounded-control border border-border bg-bg px-3 py-2 text-sm text-text outline-none focus-visible:outline-2 focus-visible:outline-primary"
        />
        {q.trim().length > 0 && q.trim().length < MIN_QUERY ? (
          <p className="text-sm text-muted">
            Type at least {MIN_QUERY} characters.
          </p>
        ) : null}
        {q.trim() === "" ? (
          <RecentSearches
            items={recent}
            onPick={(s) => setQ(s)}
            onClear={() => void clearRecent()}
          />
        ) : null}
        <ul
          id={listId}
          role="listbox"
          aria-label="Search results"
          hidden={results.length === 0}
          className="flex flex-col gap-1"
        >
          {results.map((r, i) => (
            <li
              key={`${r.type}-${r.id}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => go(r.hits?.[0]?.href ?? r.href)}
              className={`cursor-pointer rounded-control px-3 py-2 ${i === active ? "bg-bg" : ""}`}
            >
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-border px-2 text-[11px] font-semibold text-muted">
                  {TYPE_LABEL[r.type]}
                </span>
                <span className="text-sm font-semibold text-text">
                  {r.title}
                </span>
              </div>
              {r.hits?.[0] ? (
                <>
                  {breadcrumbLine(r.hits[0].breadcrumb) ? (
                    <p className="mt-0.5 text-[11px] font-semibold text-muted">{breadcrumbLine(r.hits[0].breadcrumb)}</p>
                  ) : null}
                  <HighlightedSnippet snippet={r.hits[0].snippet} className="mt-0.5 text-xs text-muted" />
                </>
              ) : r.snippet ? (
                <HighlightedSnippet snippet={r.snippet} className="mt-0.5 text-xs text-muted" />
              ) : null}
            </li>
          ))}
        </ul>
        {state === "loading" ? (
          <p role="status" className="text-sm text-muted">
            Searching…
          </p>
        ) : null}
        {state === "error" ? (
          <p className="text-sm text-danger">
            Search is unavailable right now.
          </p>
        ) : null}
        {state === "done" && results.length === 0 ? (
          <p className="text-sm text-muted">No results for “{term}”.</p>
        ) : null}
        {term ? (
          <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-2">
            <button
              type="button"
              onClick={seeAll}
              className="text-sm font-semibold text-primary"
            >
              See all results
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onAskAi(term);
              }}
              className="text-sm font-semibold text-primary"
            >
              Ask AI about “{term}”
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
