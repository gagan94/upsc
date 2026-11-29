"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ApiError, apiFetch } from "@/lib/api";
import type { FeedbackTaskView, FeedbackView } from "@/lib/types";

function TaskRow({ bookingId, task, canAdd }: { bookingId: string; task: FeedbackTaskView; canAdd: boolean }) {
  const [added, setAdded] = useState(task.added);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const add = async () => {
    if (busy || added) return;
    setBusy(true);
    setError(false);
    try {
      await apiFetch(`/bookings/${encodeURIComponent(bookingId)}/feedback/tasks/${encodeURIComponent(task.id)}/add`, { method: "POST" });
      setAdded(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === "conflict") setAdded(true);
      else setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-1 rounded-control border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-text">{task.title}</p>
          {task.dueDate ? <p className="text-xs text-muted">Due {task.dueDate}</p> : null}
        </div>
        {canAdd ? (
          <Button size="sm" variant={added ? "secondary" : "primary"} disabled={added} loading={busy} onClick={() => void add()}>
            {added ? "Added ✓" : "Add to planner"}
          </Button>
        ) : null}
      </div>
      {error ? <Banner tone="error">We couldn&apos;t add this task. Please try again.</Banner> : null}
    </li>
  );
}

export function FeedbackPanel({ bookingId, feedback, canAdd }: { bookingId: string; feedback: FeedbackView | null; canAdd: boolean }) {
  if (!feedback) {
    return (
      <section aria-labelledby="fb-h" className="rounded-card border border-border bg-surface p-4">
        <h2 id="fb-h" className="text-base font-bold text-text">Mentor feedback</h2>
        <p className="mt-2 text-sm font-semibold text-text">Awaiting mentor feedback</p>
        <p className="text-sm text-muted">Your mentor will share notes and next steps here soon.</p>
      </section>
    );
  }
  const sections: [string, string][] = [
    ["What went well", feedback.wentWell],
    ["What to improve", feedback.improve],
    ["Next action", feedback.nextAction],
  ];
  return (
    <section aria-labelledby="fb-h" className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4">
      <h2 id="fb-h" className="text-base font-bold text-text">Mentor feedback</h2>
      {sections.map(([h, body]) => (
        <div key={h}>
          <h3 className="text-sm font-bold text-text">{h}</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-text">{body}</p>
        </div>
      ))}
      {feedback.tasks.length > 0 ? (
        <div>
          <h3 className="text-sm font-bold text-text">Suggested tasks</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {feedback.tasks.map((t) => (
              <TaskRow key={t.id} bookingId={bookingId} task={t} canAdd={canAdd} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
