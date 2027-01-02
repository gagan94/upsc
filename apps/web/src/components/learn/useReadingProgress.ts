"use client";

import { useEffect } from "react";
import { apiFetch } from "@/lib/api";

/**
 * Records each section as the student reaches it: the first on opening, the others when their heading scrolls into view.
 * Best effort: a failed save never interrupts reading.
 */
export function useReadingProgress(lessonId: string, done: boolean) {
  useEffect(() => {
    if (done) return;
    const sent = new Set<number>();
    const send = (section: number) => {
      if (sent.has(section)) return;
      sent.add(section);
      void Promise.resolve(apiFetch(`/learn/lessons/${lessonId}/progress`, { method: "PUT", body: JSON.stringify({ section }) })).catch(() => sent.delete(section));
    };
    send(0);
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) send(Number(e.target.id.replace("section-", "")));
    });
    document.querySelectorAll('[id^="section-"]').forEach((h) => seen.observe(h));
    return () => seen.disconnect();
  }, [lessonId, done]);
}
