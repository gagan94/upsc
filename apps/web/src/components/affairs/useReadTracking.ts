"use client";

import { useEffect, useRef } from "react";
import { apiFetch } from "@/lib/api";

const SCROLL_DONE = 0.8;
const TIME_DONE = 0.6;

/**
 * Debounced `PUT …/position` while scrolling; calls `POST …/read` once when the reader has scrolled
 * ≥ 80% **and** spent ≥ 60% of the estimated read time on the page (tab visible).
 */
export function useReadTracking({ articleId, readMinutes, alreadyRead, enabled, onRead }: { articleId: string; readMinutes: number; alreadyRead: boolean; enabled: boolean; onRead: () => void }) {
  const done = useRef(alreadyRead);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  useEffect(() => {
    done.current = alreadyRead;
  }, [alreadyRead]);

  useEffect(() => {
    if (!enabled) return;
    let progress = 0;
    let seconds = 0;
    let lastSent = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const compute = () => {
      const el = document.documentElement;
      const total = el.scrollHeight;
      progress = total > 0 ? Math.min(1, (window.scrollY + window.innerHeight) / total) : 0;
    };
    const maybeRead = () => {
      if (done.current || progress < SCROLL_DONE || seconds < readMinutes * 60 * TIME_DONE) return;
      done.current = true;
      apiFetch(`/affairs/articles/${articleId}/read`, { method: "POST" })
        .then(() => onReadRef.current())
        .catch(() => {
          done.current = false;
        });
    };
    const onScroll = () => {
      compute();
      clearTimeout(timer);
      timer = setTimeout(() => {
        const rounded = Math.round(progress * 100) / 100;
        if (rounded !== lastSent) {
          lastSent = rounded;
          apiFetch(`/affairs/articles/${articleId}/position`, { method: "PUT", body: JSON.stringify({ position: rounded }) }).catch(() => {});
        }
      }, 1500);
      maybeRead();
    };
    const tick = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      seconds += 1;
      maybeRead();
    }, 1000);
    window.addEventListener("scroll", onScroll, { passive: true });
    compute();
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, [articleId, readMinutes, enabled]);
}
