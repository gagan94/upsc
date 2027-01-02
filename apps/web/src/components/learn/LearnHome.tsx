"use client";

import Link from "next/link";
import { useState } from "react";
import { ProgressBar } from "@/components/home/ProgressBar";
import { SubjectCard } from "@/components/SubjectCard";
import { Chips } from "@/components/ui/Chips";
import { Select } from "@/components/ui/Select";
import type { LearnProgress, SubjectProgress, SubjectSummary } from "@/lib/types";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "in_progress", label: "In progress" },
  { value: "not_started", label: "Not started" },
  { value: "completed", label: "Completed" },
];

const stateOf = (p: SubjectProgress | undefined) => (!p || p.started === 0 ? "not_started" : p.completed >= p.total ? "completed" : "in_progress");

export function LearnHome({ subjects, progress }: { subjects: SubjectSummary[]; progress: LearnProgress | null }) {
  const [filter, setFilter] = useState("all");
  const byId = new Map(progress?.subjects.map((p) => [p.subjectId, p]));
  const [search, setSearch] = useState("");
  const [paper, setPaper] = useState("");
  const papers = [...new Set(subjects.map((s) => s.gsPaper))].sort();
  const words = search.trim().toLowerCase();
  const shown = subjects.filter(
    (s) => (!progress || filter === "all" || stateOf(byId.get(s.id)) === filter) && (!paper || s.gsPaper === paper) && (!words || s.title.toLowerCase().includes(words)),
  );
  const next = progress?.continue;
  return (
    <div className="flex flex-col gap-4">
      {next ? (
        <section aria-labelledby="learn-continue" className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
          <h2 id="learn-continue" className="text-sm font-semibold text-muted">
            Continue learning
          </h2>
          <p className="text-lg font-bold text-text">{next.title}</p>
          <p className="text-sm text-muted">
            {next.subject} › {next.module} · {next.pct}% read
          </p>
          <ProgressBar percent={next.pct} label={`${next.title} progress`} />
          <Link href={`/learn/lessons/${next.lessonId}?section=${next.section}`} className="w-fit rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text">
            {next.pct >= 100 ? "Finish lesson" : "Resume reading"}
          </Link>
        </section>
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[12rem] flex-1">
          <label htmlFor="learn-search" className="sr-only">
            Search subjects
          </label>
          <input id="learn-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search subjects" className="h-10 w-full rounded-control border border-border bg-surface px-3 text-sm text-text" />
        </div>
        <Select label="GS paper" value={paper} onChange={(e) => setPaper(e.target.value)} options={[{ value: "", label: "All papers" }, ...papers.map((p) => ({ value: p, label: p }))]} />
      </div>
      {progress ? <Chips label="Filter subjects" options={FILTERS} value={filter} onChange={setFilter} /> : null}
      {shown.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">No subjects match this filter.</p>
      ) : (
        <div className="grid grid-cols-1 gap-gap md:grid-cols-2 xl:grid-cols-3">
          {shown.map((s) => (
            <SubjectCard key={s.id} subject={s} progress={byId.get(s.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
