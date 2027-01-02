"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardEditorDialog } from "@/components/revision/CardEditorDialog";
import { StartSessionDialog } from "@/components/revision/StartSessionDialog";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { CARD_TYPE_LABEL, CARD_TYPE_OPTIONS, cardsQuery, dueLabel, FILTERS, plural, STATE_LABEL, type CardFilter } from "@/lib/revision";
import { Select } from "@/components/ui/Select";
import type { RevisionCard, RevisionOverview as Overview } from "@/lib/types";

/** Revision home: today's numbers, resume, subjects, and the card list with filters. */
export interface CardListQuery {
  q?: string;
  type?: string;
  subject?: string;
}

export function RevisionOverview({
  overview,
  cards: initialCards,
  total,
  nextCursor: initialCursor = null,
  filter,
  query = {},
}: {
  overview: Overview;
  cards: RevisionCard[];
  total: number;
  nextCursor?: string | null;
  filter: CardFilter;
  query?: CardListQuery;
}) {
  const router = useRouter();
  const [start, setStart] = useState<{ subject?: string } | null>(null);
  const [editing, setEditing] = useState<RevisionCard | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cards, setCards] = useState(initialCards);
  const [cursor, setCursor] = useState(initialCursor);
  const [search, setSearch] = useState(query.q ?? "");
  const [more, setMore] = useState(false);
  const { today, scheduled, mistakes, resume } = overview;
  const empty = scheduled.total === 0;
  const href = (f: CardFilter, q: CardListQuery) => {
    const sp = new URLSearchParams();
    if (f !== "today") sp.set("filter", f);
    if (q.q) sp.set("q", q.q);
    if (q.type) sp.set("type", q.type);
    if (q.subject) sp.set("subject", q.subject);
    const s = sp.toString();
    return s ? `/revision?${s}` : "/revision";
  };
  const loadMore = async () => {
    if (!cursor || more) return;
    setMore(true);
    try {
      const r = await apiFetch<{ cards: RevisionCard[]; nextCursor: string | null }>(`/revision/cards${cardsQuery(filter, { ...query, cursor })}`);
      setCards((c) => [...c, ...r.cards]);
      setCursor(r.nextCursor);
    } catch {
      setNotice("We couldn't load more cards. Please try again.");
    } finally {
      setMore(false);
    }
  };

  const addMistakes = async () => {
    setBusy(true);
    try {
      const r = await apiFetch<{ created: number }>("/revision/mistakes/sync", { method: "POST" });
      setNotice(r.created ? `Added ${plural(r.created, "mistake card")}. They start tomorrow.` : "All your mistakes already have cards.");
      router.refresh();
    } catch {
      setNotice("We couldn't add your mistakes. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-text">Revision</h1>
        <div className="flex items-center gap-2">
          <Link href="/revision/trends" className="rounded-control border border-border px-3 py-1.5 text-sm font-semibold text-text">
            Trends
          </Link>
          <Button variant="secondary" onClick={() => setEditing("new")}>
            New card
          </Button>
        </div>
      </div>

      {notice ? <Banner tone="info">{notice}</Banner> : null}

      {resume ? (
        <section className="flex items-center justify-between gap-3 rounded-card border border-primary bg-surface p-4">
          <div>
            <h2 className="text-sm font-semibold text-text">{resume.status === "paused" ? "Paused session" : "Session in progress"}</h2>
            <p className="text-sm text-muted">
              {resume.answered} of {resume.total} done
            </p>
          </div>
          <Link href={`/revision/session/${resume.id}`} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
            Continue
          </Link>
        </section>
      ) : null}

      {empty ? (
        <section className="rounded-card border border-border bg-surface p-6 text-center">
          <h2 className="text-lg font-semibold text-text">No cards yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Revision cards help you remember what you study. Make one yourself, or turn a saved note passage into a card.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button onClick={() => setEditing("new")}>Make a card</Button>
            <Link href="/notes" className="rounded-control border border-border px-4 py-2 text-sm font-semibold text-text">
              Open my notes
            </Link>
            <Button variant="secondary" loading={busy} onClick={addMistakes}>
              Add my mistakes
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section aria-label="Today" className="rounded-card border border-border bg-surface p-4">
            <p className="text-sm text-muted">Today</p>
            {today.toReview === 0 && today.doneToday > 0 ? (
              <>
                <p className="mt-1 text-3xl font-bold text-text">Done for today</p>
                <p className="mt-1 text-sm text-muted">
                  ✓ {plural(today.doneToday, "card")} revised today.{scheduled.upcoming ? ` ${plural(scheduled.upcoming, "card")} coming up later.` : ""}
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 text-3xl font-bold text-text">{plural(today.toReview, "card")} to review</p>
                <p className="mt-1 text-sm text-muted">
                  {today.overdue ? `${today.overdue} overdue · ` : ""}
                  {today.newCards} new · {today.doneToday} done today
                </p>
              </>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {today.toReview > 0 ? <Button onClick={() => setStart({})}>Start revising</Button> : null}
              <Button variant="secondary" onClick={() => setStart({})}>
                {today.toReview > 0 ? "Choose cards" : "Practise anyway"}
              </Button>
            </div>
            {today.toReview === 0 && today.doneToday === 0 ? <p className="mt-2 text-sm text-muted">You&apos;re all caught up. {scheduled.upcoming ? `${plural(scheduled.upcoming, "card")} coming up later.` : ""}</p> : null}
          </section>

          {mistakes.total > 0 ? (
            <section className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
              <div>
                <h2 className="text-sm font-semibold text-text">Mistakes</h2>
                <p className="text-sm text-muted">
                  {plural(mistakes.total, "mistake card")} · {mistakes.due} due
                </p>
              </div>
              <Button variant="secondary" onClick={addMistakes} loading={busy}>
                Add my mistakes
              </Button>
            </section>
          ) : null}

          {overview.subjects.length ? (
            <section aria-labelledby="rev-subjects">
              <h2 id="rev-subjects" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                By subject
              </h2>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {overview.subjects.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-card border border-border bg-surface p-3">
                    <div>
                      <p className="text-sm font-semibold text-text">{s.title}</p>
                      <p className="text-xs text-muted">
                        {plural(s.total, "card")} · {s.due} due
                      </p>
                    </div>
                    <Button size="sm" variant="secondary" disabled={s.due === 0} aria-label={`Revise ${s.title}`} onClick={() => setStart({ subject: s.id })}>
                      Revise
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="rev-cards">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="rev-cards" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                Cards
              </h2>
              <div role="group" aria-label="Filter cards" className="flex flex-wrap gap-2">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={f.id === filter}
                    onClick={() => router.push(href(f.id, query))}
                    className={`rounded-full border px-3 py-1 text-sm ${f.id === filter ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <form
              role="search"
              aria-label="Card search"
              className="mt-2 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                // A search looks through every card, whichever chip was selected.
                const q = search.trim() || undefined;
                router.push(href(q ? "all" : filter, { ...query, q }));
              }}
            >
              <div className="relative min-w-[14rem] flex-1">
                <label htmlFor="rev-search" className="sr-only">
                  Search cards
                </label>
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  id="rev-search"
                  type="search"
                  enterKeyHint="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search all your cards"
                  maxLength={100}
                  className="h-10 w-full rounded-control border border-border bg-surface pl-9 pr-9 text-sm text-text [&::-webkit-search-cancel-button]:hidden"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch("");
                      if (query.q) router.push(href(filter, { ...query, q: undefined }));
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control p-1 text-muted hover:bg-bg hover:text-text"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <Select label="Card type" value={query.type ?? ""} onChange={(e) => router.push(href(filter, { ...query, type: e.target.value || undefined }))} options={CARD_TYPE_OPTIONS} />
              {overview.subjects.length ? (
                <Select label="Subject" value={query.subject ?? ""} onChange={(e) => router.push(href(filter, { ...query, subject: e.target.value || undefined }))} options={[{ value: "", label: "All subjects" }, ...overview.subjects.map((s) => ({ value: s.id, label: s.title }))]} />
              ) : null}
            </form>
            {cards.length === 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
                <p>{query.q || query.type || query.subject ? "No cards match." : filter === "today" ? "Nothing due today." : "No cards here."}</p>
                {filter !== "all" ? (
                  <button type="button" onClick={() => router.push(href("all", query))} className="font-semibold text-primary">
                    Show all cards
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {cards.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setEditing(c)} className="w-full rounded-card border border-border bg-surface p-3 text-left hover:bg-bg">
                      <p className="line-clamp-2 text-sm font-semibold text-text">{c.front}</p>
                      <p className="mt-1 text-xs text-muted">
                        {[CARD_TYPE_LABEL[c.type], c.subject?.title, c.state === "suspended" || c.state === "archived" ? STATE_LABEL[c.state] : dueLabel(c.dueAt), c.isSample ? "Sample" : null].filter(Boolean).join(" · ")}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {cursor ? (
              <div className="mt-3 flex items-center gap-3">
                <Button variant="secondary" loading={more} onClick={() => void loadMore()}>
                  Show more
                </Button>
                <span className="text-xs text-muted">
                  Showing {cards.length} of {total}
                </span>
              </div>
            ) : null}
          </section>
        </>
      )}

      {start ? <StartSessionDialog open onClose={() => setStart(null)} subjects={overview.subjects} initialSubject={start.subject} /> : null}
      {editing ? (
        <CardEditorDialog
          open
          card={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
          onChanged={(changed) => {
            const id = editing === "new" ? null : editing.id;
            if (changed) setCards((cs) => cs.map((c) => (c.id === id ? changed : c)));
            else {
              setCards((cs) => cs.filter((c) => c.id !== id));
              setEditing(null);
            }
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
