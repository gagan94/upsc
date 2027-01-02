"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ProgressBar } from "@/components/home/ProgressBar";
import { AddToRevisionButton } from "@/components/revision/AddToRevisionButton";
import { AddToRevisionDialog, type SourceChoice } from "@/components/revision/AddToRevisionDialog";
import { apiFetch } from "@/lib/api";
import type { ModuleRecap } from "@/lib/types";

/** The end of a lesson: mark it complete (optionally making revision cards), then move on. */
export function LessonComplete({
  lessonId,
  moduleId,
  next,
  done,
  choices,
}: {
  lessonId: string;
  moduleId: string;
  next: { id: string; title: string } | null;
  done: boolean;
  choices: SourceChoice[];
}) {
  const [finished, setFinished] = useState(done);
  const [revise, setRevise] = useState(true);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const [recap, setRecap] = useState<Pick<ModuleRecap, "completed" | "total" | "subject"> | null>(null);
  useEffect(() => {
    if (!finished) return;
    let live = true;
    // An extra: if it cannot be loaded, the next steps below still work.
    void Promise.resolve(apiFetch<ModuleRecap>(`/learn/modules/${moduleId}/recap`))
      .then((r) => {
        if (live && r?.total) setRecap(r);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [finished, moduleId]);

  const complete = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await apiFetch(`/learn/lessons/${lessonId}/complete`, { method: "POST" });
      setFinished(true);
      if (revise && choices.length) setDialog(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="lesson-done" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <h2 id="lesson-done" className="text-sm font-semibold text-text">
        {finished ? "Lesson complete" : "Finished this lesson?"}
      </h2>
      {finished && recap ? (
        <div className="flex flex-col gap-1">
          <ProgressBar percent={Math.round((100 * recap.completed) / recap.total)} label="Module progress" />
          <p className="text-xs text-muted">
            {recap.completed} of {recap.total} lessons in this module done
          </p>
        </div>
      ) : null}
      {finished ? (
        <div className="flex flex-wrap items-center gap-3">
          {recap ? (
            <Link href={`/prelims/new?subject=${recap.subject.syllabusNodeId}`} className="text-sm font-semibold text-primary">
              Practise this subject
            </Link>
          ) : null}
          <AddToRevisionButton label="Add to revision" className="rounded-control border border-border px-4 py-2 text-sm font-semibold text-primary" choices={choices} />
          <Link href={`/learn/modules/${moduleId}`} className="text-sm font-semibold text-primary">
            Module recap
          </Link>
          {next ? (
            <Link href={`/learn/lessons/${next.id}`} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
              Next lesson: {next.title}
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {choices.length ? (
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={revise} onChange={(e) => setRevise(e.target.checked)} />
              Add to revision
            </label>
          ) : (
            <span />
          )}
          <button type="button" disabled={busy} onClick={() => void complete()} className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text disabled:opacity-60">
            Mark complete
          </button>
        </div>
      )}
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          We couldn&apos;t save that. Please try again.
        </p>
      ) : null}
      {dialog ? <AddToRevisionDialog open onClose={() => setDialog(false)} choices={choices} /> : null}
    </section>
  );
}
