"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch } from "@/lib/api";
import { topicPath } from "@/lib/notes-views";
import type { NodeRef, TopicOption, TopicRef } from "@/lib/types";

const DEBOUNCE_MS = 250;

/** Picks (or clears) the syllabus topic of a note or section. Shows "Subject › Topic" once chosen. */
export function TopicPicker({
  value,
  onChange,
  label = "Topic",
  inheritedFrom,
}: {
  value: TopicRef | null;
  onChange: (topic: TopicRef | null) => void;
  label?: string;
  /** Shown when no topic is set here but one applies from the note ("Uses the note's topic: …"). */
  inheritedFrom?: TopicRef | null;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<TopicOption[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    setState("loading");
    const timer = setTimeout(() => {
      apiFetch<{ topics: TopicOption[] }>(`/notes/topics${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
        .then((r) => {
          if (mine !== seq.current) return;
          setOptions(r.topics);
          setState("idle");
        })
        .catch(() => {
          if (mine === seq.current) setState("error");
        });
    }, q ? DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [open, q]);

  const pick = (o: TopicOption) => {
    onChange({ id: o.id, title: o.title, subject: o.subject });
    setOpen(false);
  };
  const shown = value ? topicPath(value.subject, value) : null;
  const inherited = !value && inheritedFrom ? topicPath(inheritedFrom.subject, inheritedFrom) : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold text-text">{label}</span>
      <span className="text-sm text-muted">{shown ?? (inherited ? `Uses the note's topic: ${inherited}` : "None")}</span>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} aria-label={`${value ? "Change" : "Choose"} ${label.toLowerCase()}`}>
        {value ? "Change" : "Choose"}
      </Button>
      {value ? (
        <Button size="sm" variant="secondary" onClick={() => onChange(null)} aria-label={`Clear ${label.toLowerCase()}`}>
          Clear
        </Button>
      ) : null}
      <Modal open={open} onClose={() => setOpen(false)} title={`Choose ${label.toLowerCase()}`}>
        <div className="flex flex-col gap-3">
          <input
            type="search"
            aria-label="Search topics"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search topics"
            className="rounded-control border border-border bg-surface px-3 py-2 text-sm text-text"
          />
          {state === "error" ? <p role="alert" className="text-sm text-danger">We couldn&apos;t load topics. Please try again.</p> : null}
          {state === "loading" && options.length === 0 ? <p role="status" className="text-sm text-muted">Loading…</p> : null}
          {state === "idle" && options.length === 0 ? <p className="text-sm text-muted">No topics match.</p> : null}
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" aria-label="Topics">
            {options.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => pick(o)} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-left hover:bg-bg">
                  <span className="block text-sm font-semibold text-text">{o.title}</span>
                  <span className="block text-xs text-muted">{[o.subject?.title, o.unit?.title].filter((x: NodeRef["title"] | undefined) => x).join(" › ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  );
}
