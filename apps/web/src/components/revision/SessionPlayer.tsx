"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiError } from "@/lib/api";
import { Modal } from "@/components/ui/Modal";
import { CARD_TYPE_LABEL, MAX_FORGOT_PER_SESSION, RATINGS, readQueue, sourceUrl, writeQueue, type QueuedAnswer } from "@/lib/revision";
import type { Rating, RevisionSession, SessionCard } from "@/lib/types";

/** Cards still to answer, current one first. */
export function openCards(session: RevisionSession, queued: QueuedAnswer[]): SessionCard[] {
  const done = new Set(queued.filter((q) => q.rating !== "again").map((q) => q.cardId));
  // Forgets still waiting to be sent count too.
  const open = session.cards
    .filter((c) => !c.answeredAt && !done.has(c.id))
    .map((c) => ({ ...c, forgot: (c.forgot ?? 0) + queued.filter((q) => q.cardId === c.id && q.rating === "again").length }))
    .filter((c) => c.forgot < MAX_FORGOT_PER_SESSION);
  const i = open.findIndex((c) => c.id === session.currentCardId);
  return i > 0 ? [...open.slice(i), ...open.slice(0, i)] : open;
}

/**
 * One card at a time: show the question, reveal the answer, rate how well you remembered.
 * Ratings go to the server in order. If the network drops they wait on this device (and survive a reload) and are sent later.
 */
export function SessionPlayer({ session }: { session: RevisionSession }) {
  const router = useRouter();
  const initialQueue = useRef<QueuedAnswer[] | null>(null);
  if (initialQueue.current === null) initialQueue.current = typeof window === "undefined" ? [] : readQueue(session.id);
  const [queue, setQueue] = useState<QueuedAnswer[]>(initialQueue.current);
  const [open, setOpen] = useState<SessionCard[]>(() => openCards(session, initialQueue.current ?? []));
  const [revealed, setRevealed] = useState(false);
  const [doneCount, setDoneCount] = useState(session.answered);
  const [error, setError] = useState<string | null>(null);
  /** True once a send has actually failed, until one works again. */
  const [offline, setOffline] = useState(false);
  const [lastSynced, setLastSynced] = useState(false);
  const seq = useRef(Math.floor(Date.now() / 1000) % 1_000_000);
  const shownAt = useRef(Date.now());
  const flushing = useRef<Promise<boolean> | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const finish = useCallback(() => router.push(`/revision/session/${session.id}/recap`), [router, session.id]);

  const send = useCallback(async (): Promise<boolean> => {
    const stop = (ok: boolean) => {
      flushing.current = null;
      return ok;
    };
    while (queueRef.current.length) {
      const a = queueRef.current[0];
      try {
        await apiFetch(`/revision/sessions/${session.id}/answer`, { method: "POST", body: JSON.stringify(a) });
      } catch (e) {
        // A rejected answer (not a network problem) must not block the ones behind it.
        if (!(e instanceof ApiError) || e.status >= 500 || e.code === "network_error") {
          setOffline(true);
          return stop(false);
        }
        if (e.code === "session_paused" || e.code === "session_closed") {
          setError(e.code === "session_paused" ? "This session is paused. Resume it from Revision." : "This session has ended.");
          return stop(false);
        }
      }
      setOffline(false);
      const rest = queueRef.current.slice(1);
      queueRef.current = rest;
      setQueue(rest);
      writeQueue(session.id, rest);
    }
    return stop(true);
  }, [session.id]);

  /** One sender at a time; anyone who asks while it is running waits for the same result. */
  const flush = useCallback((): Promise<boolean> => {
    // Nothing waiting and nobody sending: done. Otherwise `send` awaits at least once before it can release the slot.
    if (!queueRef.current.length && !flushing.current) return Promise.resolve(true);
    flushing.current ??= send();
    return flushing.current;
  }, [send]);

  useEffect(() => {
    void flush();
    const online = () => void flush();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [flush]);

  const card = open[0];

  const rate = useCallback(
    async (rating: Rating) => {
      if (!card || !revealed) return;
      const answer: QueuedAnswer = { cardId: card.id, rating, clientSeq: (seq.current += 1), timeMs: Math.min(Date.now() - shownAt.current, 3_600_000) };
      const next = [...queueRef.current, answer];
      queueRef.current = next;
      setQueue(next);
      writeQueue(session.id, next);
      const rest = open.slice(1);
      const forgot = (card.forgot ?? 0) + (rating === "again" ? 1 : 0);
      const leaves = rating !== "again" || forgot >= MAX_FORGOT_PER_SESSION;
      const after = leaves ? rest : [...rest, { ...card, forgot }];
      if (leaves) setDoneCount((n) => n + 1);
      setOpen(after);
      setRevealed(false);
      setLastSynced(false);
      shownAt.current = Date.now();
      const ok = await flush();
      if (ok) setLastSynced(leaves);
      if (ok && after.length === 0) finish();
    },
    [card, revealed, open, session.id, flush, finish],
  );

  const undo = async () => {
    try {
      await apiFetch(`/revision/sessions/${session.id}/undo`, { method: "POST" });
      router.refresh();
      window.location.reload();
    } catch {
      setError("We couldn't undo that. Please try again.");
    }
  };

  const pause = async () => {
    if (!(await flush())) {
      setError("Your last answers are still waiting to send. Check your connection and try again.");
      return;
    }
    try {
      await apiFetch(`/revision/sessions/${session.id}/pause`, { method: "POST" });
      router.push("/revision");
    } catch {
      setError("We couldn't pause the session. Please try again.");
    }
  };

  const end = async () => {
    if (!(await flush())) {
      setError("Your last answers are still waiting to send. Check your connection and try again.");
      return;
    }
    try {
      await apiFetch(`/revision/sessions/${session.id}/finish`, { method: "POST" });
      finish();
    } catch {
      setError("We couldn't end the session. Please try again.");
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) {
        if (t?.tagName === "BUTTON") return;
        e.preventDefault();
        setRevealed(true);
      } else if (revealed) {
        const r = RATINGS.find((x) => x.key === e.key);
        if (r) void rate(r.rating);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed, rate]);

  const [resuming, setResuming] = useState(false);
  const [pausing, setPausing] = useState(false);
  const resume = async () => {
    setResuming(true);
    try {
      await apiFetch(`/revision/sessions/${session.id}/resume`, { method: "POST" });
      window.location.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "session_expired") return router.push(`/revision/session/${session.id}/recap`);
      setError("We couldn't resume the session. Please try again.");
      setResuming(false);
    }
  };

  if (session.status === "paused") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-card border border-border bg-surface p-8 text-center">
        <h1 className="text-xl font-bold text-text">Session paused</h1>
        <p className="text-sm text-muted">
          {session.answered} of {session.total} done. Pick up where you left off.
        </p>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button loading={resuming} onClick={resume}>
          Resume
        </Button>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface p-8 text-center">
        <h1 className="text-xl font-bold text-text">{queue.length ? "Saving your answers…" : "All done"}</h1>
        {queue.length && offline ? <p className="text-sm text-muted">Waiting for a connection. Your answers are saved on this device.</p> : null}
        {queue.length && offline ? <Button onClick={() => void flush().then((ok) => ok && finish())}>Try again</Button> : null}
        {queue.length && !offline ? <p className="text-sm text-muted">{queue.length} left to send. Keep this page open.</p> : null}
        {!queue.length ? <Button onClick={finish}>See results</Button> : null}
      </div>
    );
  }

  const position = Math.min(doneCount + 1, session.total);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link href="/revision" onClick={(e) => { e.preventDefault(); setPausing(true); }} className="text-sm font-semibold text-primary">
          ← Pause
        </Link>
        <p className="text-sm text-muted" aria-live="polite">
          Card {position} of {session.total}
        </p>
        <button type="button" onClick={undo} disabled={!lastSynced} className="text-sm font-semibold text-primary disabled:text-muted">
          Undo
        </button>
      </div>
      <div role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={session.total} aria-valuenow={doneCount} className="h-1.5 overflow-hidden rounded-full bg-border">
        <div className="h-full bg-primary" style={{ width: `${session.total ? (doneCount / session.total) * 100 : 0}%` }} />
      </div>

      {queue.length && offline ? <Banner tone="warning">Saved on this device. We&apos;ll send {queue.length === 1 ? "it" : "them"} when you&apos;re back online.</Banner> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}

      <Modal open={pausing} onClose={() => setPausing(false)} title="Pause session">
        <p className="text-sm text-text">Your place is saved. Continue within 24 hours from Revision.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPausing(false)}>
            Keep going
          </Button>
          <Button variant="secondary" onClick={() => void end()}>
            End session
          </Button>
          <Button onClick={() => void pause()}>Pause</Button>
        </div>
      </Modal>

      <article className="rounded-card border border-border bg-surface p-5" aria-label="Card">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          {[CARD_TYPE_LABEL[card.type], card.subject?.title, card.isSample ? "Sample" : null].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-3 whitespace-pre-wrap text-lg text-text">{card.front}</p>
        {revealed ? (
          <div className="mt-4 border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Answer</p>
            <p className="mt-1 whitespace-pre-wrap text-base text-text">{card.back}</p>
            {card.source ? (
              <p className="mt-3 text-xs text-muted">
                From: {card.source.label}
                {sourceUrl(card.source) ? (
                  <>
                    {" · "}
                    <a href={sourceUrl(card.source)!} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary">
                      Open source
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}
      </article>

      {revealed ? (
        <div role="group" aria-label="How well did you remember?" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RATINGS.map((r) => (
            <button key={r.rating} type="button" onClick={() => void rate(r.rating)} className="flex flex-col items-center rounded-card border border-border bg-surface px-3 py-3 text-sm hover:bg-bg">
              <span className="font-semibold text-text">{r.label}</span>
              <span className="text-xs text-muted">{r.rating === "again" && card.forgot ? "Try it another day" : r.hint}</span>
            </button>
          ))}
        </div>
      ) : (
        <Button onClick={() => setRevealed(true)}>Show answer</Button>
      )}
    </div>
  );
}
