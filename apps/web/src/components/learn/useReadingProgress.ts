"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { LessonState } from "@/lib/types";

/**
 * Records each section as the student reaches it: the first on opening, the others when their heading scrolls into view.
 * Best effort: a failed save never interrupts reading. Returns the latest progress the server reported, if any.
 */
export function useReadingProgress(lessonId: string, done: boolean): LessonState | null {
  const [state, setState] = useState<LessonState | null>(null);
  useEffect(() => {
    if (done) return;
    const sent = new Set<number>();
    const send = (section: number) => {
      if (sent.has(section)) return;
      sent.add(section);
      void Promise.resolve(apiFetch<{ progress?: LessonState }>(`/learn/lessons/${lessonId}/progress`, { method: "PUT", body: JSON.stringify({ section }) }))
        .then((r) => {
          // Answers can arrive out of order; progress only grows.
          if (r?.progress) setState((s) => (s && s.pct > r.progress!.pct ? s : r.progress!));
        })
        .catch(() => sent.delete(section));
    };
    send(0);
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) send(Number(e.target.id.replace("section-", "")));
    });
    document.querySelectorAll('[id^="section-"]').forEach((h) => seen.observe(h));
    return () => seen.disconnect();
  }, [lessonId, done]);
  return state;
}
