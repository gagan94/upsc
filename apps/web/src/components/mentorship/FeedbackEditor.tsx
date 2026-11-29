"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { ApiError, apiFetch } from "@/lib/api";

const MAX_TASKS = 8;
interface TaskDraft {
  key: number;
  title: string;
  dueDate: string;
}

function Counter({ name, value, max }: { name: string; value: string; max: number }) {
  return (
    <p data-counter={name} className="text-right text-xs text-muted" aria-live="polite">
      {value.length}/{max}
    </p>
  );
}

export function FeedbackEditor({ bookingId, onClose, onPublished }: { bookingId: string; onClose: () => void; onPublished: () => void }) {
  const [wentWell, setWentWell] = useState("");
  const [improve, setImprove] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [tasks, setTasks] = useState<TaskDraft[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid =
    wentWell.trim().length >= 1 && wentWell.length <= 2000 && improve.trim().length >= 1 && improve.length <= 2000 && nextAction.trim().length >= 1 && nextAction.length <= 1000;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/mentor/bookings/${encodeURIComponent(bookingId)}/feedback`, {
        method: "POST",
        body: JSON.stringify({
          wentWell: wentWell.trim(),
          improve: improve.trim(),
          nextAction: nextAction.trim(),
          tasks: tasks.filter((t) => t.title.trim()).map((t) => ({ title: t.title.trim(), dueDate: t.dueDate || null })),
        }),
      });
      onPublished();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === "already_published") onPublished();
      else {
        setError("We couldn't publish your feedback. Please try again.");
        setBusy(false);
      }
    }
  };

  return (
    <Modal open onClose={onClose} title="Write feedback">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-xs text-muted">Private to the student</p>
        <Field multiline rows={3} label="What went well" value={wentWell} maxLength={2000} onChange={(e) => setWentWell(e.target.value)} />
        <Counter name="wentWell" value={wentWell} max={2000} />
        <Field multiline rows={3} label="What to improve" value={improve} maxLength={2000} onChange={(e) => setImprove(e.target.value)} />
        <Counter name="improve" value={improve} max={2000} />
        <Field multiline rows={2} label="Next action" value={nextAction} maxLength={1000} onChange={(e) => setNextAction(e.target.value)} />
        <Counter name="nextAction" value={nextAction} max={1000} />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-text">Suggested tasks (optional, up to {MAX_TASKS})</legend>
          {tasks.map((t, i) => (
            <div key={t.key} className="flex flex-col gap-2 rounded-control border border-border p-2">
              <Field label={`Task title ${i + 1}`} value={t.title} maxLength={200} onChange={(e) => setTasks((ts) => ts.map((x) => (x.key === t.key ? { ...x, title: e.target.value } : x)))} />
              <Field label={`Due date ${i + 1} (optional)`} type="date" value={t.dueDate} onChange={(e) => setTasks((ts) => ts.map((x) => (x.key === t.key ? { ...x, dueDate: e.target.value } : x)))} />
              <Button size="sm" variant="ghost" aria-label={`Remove task ${i + 1}`} onClick={() => setTasks((ts) => ts.filter((x) => x.key !== t.key))}>
                Remove
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            disabled={tasks.length >= MAX_TASKS}
            onClick={() => {
              setTasks((ts) => [...ts, { key: nextKey, title: "", dueDate: "" }]);
              setNextKey((k) => k + 1);
            }}
          >
            Add suggested task
          </Button>
        </fieldset>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button type="submit" disabled={!valid} loading={busy}>
          Publish feedback
        </Button>
      </form>
    </Modal>
  );
}
