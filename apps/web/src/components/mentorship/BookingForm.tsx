"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { ApiError, apiFetch } from "@/lib/api";
import { formatSessionTime } from "@/lib/mentorship-format";
import type { SlotView } from "@/lib/types";

const MIN = 10;
const MAX = 300;

export function BookingForm({ mentorId, mentorName, slot, onSlotTaken }: { mentorId: string; mentorName: string; slot: SlotView; onSlotTaken: () => void }) {
  const router = useRouter();
  const [goal, setGoal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const len = goal.trim().length;
  const valid = len >= MIN && len <= MAX;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/bookings", { method: "POST", body: JSON.stringify({ mentorId, start: slot.start, goal: goal.trim() }) });
      router.push("/mentorship?tab=sessions&booked=1");
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.code === "slot_taken" || e.code === "slot_unavailable")) onSlotTaken();
      else setError("We couldn't book this session. Please try again.");
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field
        multiline
        rows={3}
        label="Session goal (required)"
        value={goal}
        maxLength={MAX}
        onChange={(e) => setGoal(e.target.value)}
        hint={`At least ${MIN} characters. What should the mentor focus on?`}
      />
      <p className="text-right text-xs text-muted" aria-live="polite">
        {goal.length}/{MAX}
      </p>
      <div className="rounded-control border border-border bg-bg p-3">
        <h3 className="text-sm font-bold text-text">Review and confirm</h3>
        <dl className="mt-2 grid grid-cols-[80px_1fr] gap-y-1 text-sm">
          <dt className="text-muted">Mentor</dt>
          <dd className="text-text">{mentorName}</dd>
          <dt className="text-muted">Time</dt>
          <dd className="text-text">{formatSessionTime(slot.start)}</dd>
          <dt className="text-muted">Goal</dt>
          <dd className="break-words text-text">{goal.trim() || "—"}</dd>
        </dl>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button type="submit" disabled={!valid} loading={busy}>
        Confirm booking
      </Button>
    </form>
  );
}
