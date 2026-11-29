"use client";

import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import { formatSessionTime } from "@/lib/mentorship-format";
import type { BookingView, FeedbackView } from "@/lib/types";
import { FeedbackEditor } from "./FeedbackEditor";

function ReadOnlyFeedback({ bookingId, onClose }: { bookingId: string; onClose: () => void }) {
  const [state, setState] = useState<{ feedback: FeedbackView | null } | "loading" | "error">("loading");
  useEffect(() => {
    let live = true;
    apiFetch<{ feedback: FeedbackView | null }>(`/bookings/${encodeURIComponent(bookingId)}/feedback`).then(
      (r) => live && setState(r),
      () => live && setState("error"),
    );
    return () => {
      live = false;
    };
  }, [bookingId]);
  return (
    <Modal open onClose={onClose} title="Feedback you published">
      {state === "loading" ? <p className="text-sm text-muted">Loading…</p> : null}
      {state === "error" ? <Banner tone="error">We couldn&apos;t load the feedback.</Banner> : null}
      {typeof state === "object" ? (
        state.feedback ? (
          <div className="flex flex-col gap-3 text-sm">
            {(
              [
                ["What went well", state.feedback.wentWell],
                ["What to improve", state.feedback.improve],
                ["Next action", state.feedback.nextAction],
              ] as const
            ).map(([h, t]) => (
              <section key={h}>
                <h3 className="font-semibold text-text">{h}</h3>
                <p className="whitespace-pre-wrap break-words text-text">{t}</p>
              </section>
            ))}
            {state.feedback.tasks.length > 0 ? (
              <section>
                <h3 className="font-semibold text-text">Suggested tasks</h3>
                <ul className="list-disc pl-5 text-text">
                  {state.feedback.tasks.map((t) => (
                    <li key={t.id}>
                      {t.title}
                      {t.dueDate ? <span className="text-muted"> · due {t.dueDate}</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted">No feedback found.</p>
        )
      ) : null}
    </Modal>
  );
}

export function MentorLog({ bookings }: { bookings: BookingView[] }) {
  const [published, setPublished] = useState<Set<string>>(new Set());
  const [writing, setWriting] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  if (bookings.length === 0) return <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">No completed sessions yet.</p>;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {bookings.map((b) => {
          const done = b.feedbackPublished || published.has(b.id);
          return (
            <li key={b.id} className="rounded-card border border-border bg-surface p-4">
              <h3 className="text-base font-semibold text-text">{b.student.name}</h3>
              <p className="mt-1 text-sm text-muted">{formatSessionTime(b.startAt)}</p>
              <p className="mt-2 break-words text-sm text-text">{b.goal}</p>
              <div className="mt-3">
                {done ? (
                  <Button size="sm" variant="secondary" onClick={() => setViewing(b.id)}>
                    View feedback
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setWriting(b.id)}>
                    Write feedback
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {writing ? (
        <FeedbackEditor
          bookingId={writing}
          onClose={() => setWriting(null)}
          onPublished={() => {
            setPublished((s) => new Set(s).add(writing));
            setWriting(null);
          }}
        />
      ) : null}
      {viewing ? <ReadOnlyFeedback bookingId={viewing} onClose={() => setViewing(null)} /> : null}
    </>
  );
}
