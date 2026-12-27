"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardEditorDialog } from "@/components/revision/CardEditorDialog";
import { StartSessionDialog } from "@/components/revision/StartSessionDialog";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { CARD_TYPE_LABEL, dueLabel, FILTERS, plural, type CardFilter } from "@/lib/revision";
import type { RevisionCard, RevisionOverview as Overview } from "@/lib/types";

/** Revision home: today's numbers, resume, subjects, and the card list with filters. */
export function RevisionOverview({ overview, cards, total, filter }: { overview: Overview; cards: RevisionCard[]; total: number; filter: CardFilter }) {
  const router = useRouter();
  const [start, setStart] = useState<{ subject?: string } | null>(null);
  const [editing, setEditing] = useState<RevisionCard | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { today, scheduled, mistakes, resume } = overview;
  const empty = scheduled.total === 0;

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
            <p className="mt-1 text-3xl font-bold text-text">{plural(today.toReview, "card")} to review</p>
            <p className="mt-1 text-sm text-muted">
              {today.overdue ? `${today.overdue} overdue · ` : ""}
              {today.newCards} new · {today.doneToday} done today
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button disabled={today.toReview === 0} onClick={() => setStart({})}>
                Start revising
              </Button>
              <Button variant="secondary" onClick={() => setStart({})}>
                Choose cards
              </Button>
            </div>
            {today.toReview === 0 ? <p className="mt-2 text-sm text-muted">You're all caught up. {scheduled.upcoming ? `${plural(scheduled.upcoming, "card")} coming up later.` : ""}</p> : null}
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
                    onClick={() => router.push(f.id === "today" ? "/revision" : `/revision?filter=${f.id}`)}
                    className={`rounded-full border px-3 py-1 text-sm ${f.id === filter ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text"}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {cards.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No cards here.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {cards.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setEditing(c)} className="w-full rounded-card border border-border bg-surface p-3 text-left hover:bg-bg">
                      <p className="line-clamp-2 text-sm font-semibold text-text">{c.front}</p>
                      <p className="mt-1 text-xs text-muted">
                        {[CARD_TYPE_LABEL[c.type], c.subject?.title, dueLabel(c.dueAt), c.isSample ? "Sample" : null].filter(Boolean).join(" · ")}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {total > cards.length ? <p className="mt-2 text-xs text-muted">Showing {cards.length} of {total}.</p> : null}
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
        />
      ) : null}
    </div>
  );
}
