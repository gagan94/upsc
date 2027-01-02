"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "@/lib/api";

/** Starts a revision session with the due cards that came from one lesson. */
export function ReviseLessonButton({ lessonId, title, due }: { lessonId: string; title: string; due: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const start = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { session } = await apiFetch<{ session: { id: string } }>("/revision/sessions", { method: "POST", body: JSON.stringify({ source: "lesson", activityId: lessonId, size: 20 }) });
      router.push(`/revision/session/${session.id}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <span className="flex items-center gap-2">
      {failed ? (
        <span role="alert" className="text-xs text-danger">
          Couldn&apos;t start. Try again.
        </span>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void start()} aria-label={`Revise ${title} (${due} due)`} className="rounded-control border border-border px-2 py-1 text-xs font-semibold text-primary">
        Revise {due}
      </button>
    </span>
  );
}
