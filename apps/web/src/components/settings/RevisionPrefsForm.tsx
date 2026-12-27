"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { apiFetch } from "@/lib/api";
import type { RevisionPrefs } from "@/lib/types";
import { SaveFeedback } from "./SaveFeedback";
import { useSaveState } from "./useSaveState";

export function RevisionPrefsForm({ initial }: { initial: RevisionPrefs }) {
  const [daily, setDaily] = useState(String(initial.dailyReviewLimit));
  const [fresh, setFresh] = useState(String(initial.newLimit));
  const [time, setTime] = useState(initial.reminderTime ?? "");
  const [touched, setTouched] = useState(false);
  const { state, run, reset } = useSaveState();

  const d = Number(daily);
  const n = Number(fresh);
  const dailyError = !Number.isInteger(d) || d < 5 || d > 200 ? "Enter 5 to 200 cards" : null;
  const newError = !Number.isInteger(n) || n < 0 || n > 50 ? "Enter 0 to 50 cards" : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (dailyError || newError) return;
    await run(async () => {
      await apiFetch("/revision/prefs", { method: "PUT", body: JSON.stringify({ dailyReviewLimit: d, newLimit: n, reminderTime: time || null }) });
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-xl flex-col gap-5">
      <Field label="Reviews per day" hint="The most cards you'll be asked to review in a day." type="number" inputMode="numeric" min={5} max={200} value={daily} onChange={(e) => { setDaily(e.target.value); reset(); }} error={touched ? dailyError : null} />
      <Field label="New cards per day" hint="The most cards you'll meet for the first time in a day." type="number" inputMode="numeric" min={0} max={50} value={fresh} onChange={(e) => { setFresh(e.target.value); reset(); }} error={touched ? newError : null} />
      <Field label="Reminder time" hint="Saved for later. Reminders aren't sent yet." type="time" value={time} onChange={(e) => { setTime(e.target.value); reset(); }} />
      <SaveFeedback state={state} savedText="Revision settings saved." />
      <div>
        <Button type="submit" loading={state.kind === "saving"}>Save changes</Button>
      </div>
    </form>
  );
}
