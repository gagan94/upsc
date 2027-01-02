"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ProgressBar } from "@/components/home/ProgressBar";
import { AddToRevisionDialog } from "@/components/revision/AddToRevisionDialog";
import { SaveToNotesDialog, type SourceSelection } from "@/components/notes/SaveToNotesDialog";
import { LessonComplete } from "@/components/learn/LessonComplete";
import { useReadingProgress } from "@/components/learn/useReadingProgress";
import { blockText, sectionOfEachBlock } from "@/lib/lesson-blocks";
import type { LessonBlock, LessonDetail } from "@/lib/types";

interface Pending {
  blockIndex: number;
  start: number;
  end: number;
  quote: string;
}

/** The selection, if it lies inside one lesson block: the block, the offsets inside its text and the selected text. */
function readSelection(root: HTMLElement): Pending | { error: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const blockOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>("[data-block]") ?? null;
  const a = blockOf(range.startContainer);
  const b = blockOf(range.endContainer);
  if (!a || !b || !root.contains(a)) return null;
  const quote = sel.toString().trim();
  if (!quote) return null;
  if (a !== b) return { error: "Select text inside one paragraph or list." };
  const before = range.cloneRange();
  before.selectNodeContents(a);
  before.setEnd(range.startContainer, range.startOffset);
  const lead = before.toString().length;
  const raw = sel.toString();
  const start = lead + (raw.length - raw.trimStart().length);
  return { blockIndex: Number(a.dataset.block), start, end: start + quote.length, quote };
}

function Block({ block, section, focused, onSaveBlock, onRevise }: { block: LessonBlock; section: number; focused: boolean; onSaveBlock: (b: LessonBlock) => void; onRevise: (b: LessonBlock) => void }) {
  const text = blockText(block);
  const common = { "data-block": block.index } as const;
  let body: React.ReactNode;
  if (block.type === "heading") {
    body = (
      <h2 id={`section-${section}`} className="scroll-mt-20 text-xl font-bold text-text" {...common}>
        {text}
      </h2>
    );
    return <div className={focused ? "rounded-control bg-bg p-2" : ""}>{body}</div>;
  }
  if (block.type === "list") {
    const Tag = block.style === "numbered" ? "ol" : "ul";
    body = (
      <div {...common} className="flex flex-col gap-1">
        {block.title ? <p className="font-semibold text-text">{block.title}</p> : null}
        <Tag className={`${Tag === "ol" ? "list-decimal" : "list-disc"} flex flex-col gap-1 pl-6 text-text`}>
          {(block.items ?? []).map((i, k) => (
            <li key={k}>{i}</li>
          ))}
        </Tag>
      </div>
    );
  } else {
    body = (
      <p {...common} className="text-base leading-relaxed text-text">
        {text}
      </p>
    );
  }
  return (
    <div id={`block-${block.index}`} className={`group flex items-start gap-2 scroll-mt-20 ${focused ? "rounded-control bg-bg p-2 ring-2 ring-primary/30" : ""}`}>
      <div className="min-w-0 flex-1">{body}</div>
      {text ? (
        <button
          type="button"
          onClick={() => onSaveBlock(block)}
          aria-label={`Save paragraph ${block.index + 1} to notes`}
          className="shrink-0 rounded-control border border-border px-2 py-1 text-xs font-semibold text-primary hover:bg-bg"
        >
          Save
        </button>
      ) : null}
      {text ? (
        <button
          type="button"
          onClick={() => onRevise(block)}
          aria-label={`Add paragraph ${block.index + 1} to revision`}
          className="shrink-0 rounded-control border border-border px-2 py-1 text-xs font-semibold text-primary hover:bg-bg"
        >
          Revise
        </button>
      ) : null}
    </div>
  );
}

/** Reads one lesson. Select text (or tap Save beside a paragraph) to save it to a note and section. */
export function LessonReader({ lesson, focusSection, focusBlock }: { lesson: LessonDetail; focusSection?: number; focusBlock?: number }) {
  const rootRef = useRef<HTMLElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [revise, setRevise] = useState<number | null>(null);
  const sections = sectionOfEachBlock(lesson.blocks);
  const live = useReadingProgress(lesson.id, lesson.progress?.status === "completed");
  const progress = live ?? lesson.progress;
  const total = Math.max(1, lesson.sections.length);
  const contents = lesson.sections.filter((s) => s.heading);

  const onSelect = useCallback(() => {
    if (!rootRef.current) return;
    const r = readSelection(rootRef.current);
    if (r && "error" in r) {
      setHint(r.error);
      return;
    }
    setHint(null);
    // Keep the last good selection while the dialog is open (opening it can clear the browser selection).
    if (r) setPending(r);
    else if (!open) setPending(null);
  }, [open]);

  useEffect(() => {
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, [onSelect]);

  useEffect(() => {
    const target =
      focusBlock !== undefined ? document.getElementById(`block-${focusBlock}`) ?? document.getElementById(`section-${sections[focusBlock] ?? 0}`) : focusSection !== undefined ? document.getElementById(`section-${focusSection}`) : null;
    target?.scrollIntoView?.({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusBlock, focusSection]);

  const saveBlock = (b: LessonBlock) => {
    const text = blockText(b);
    setPending({ blockIndex: b.index, start: 0, end: text.length, quote: text });
    setOpen(true);
  };

  const selection: SourceSelection | null = pending ? { activityId: lesson.id, blockId: String(pending.blockIndex), start: pending.start, end: pending.end, quote: pending.quote } : null;

  return (
    <article ref={rootRef} className="flex flex-col gap-4 pb-24">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/learn" className="hover:underline">
          Learn
        </Link>
        {" › "}
        <Link href={`/learn/${lesson.subject.slug}`} className="hover:underline">
          {lesson.subject.title}
        </Link>
        {lesson.topic ? <> {" › "}{lesson.topic.title}</> : null}
      </nav>
      <Link href={`/learn/${lesson.subject.slug}#module-${lesson.module.id}`} className="w-fit text-sm font-semibold text-primary">
        ← Back to module
      </Link>
      <header>
        <h1 className="text-2xl font-bold text-text">{lesson.title}</h1>
        <p className="mt-1 text-sm text-muted">{lesson.module.title}</p>
        <p className="mt-2 text-xs text-muted">Select any text to save it to your notes, or tap Save beside a paragraph.</p>
      </header>

      {progress ? (
        <div className="flex flex-col gap-1">
          <ProgressBar percent={progress.pct} label="Lesson progress" />
          <p className="text-xs text-muted">
            {progress.status === "completed" ? "Completed" : `${progress.pct}% read · Section ${Math.min(progress.lastSection + 1, total)} of ${total}`}
          </p>
        </div>
      ) : null}
      {contents.length > 1 ? (
        <nav aria-label="Contents" className="rounded-card border border-border bg-surface p-3">
          <p className="text-sm font-semibold text-text">Contents</p>
          <ol className="mt-1 flex flex-col gap-1">
            {contents.map((s) => (
              <li key={s.index}>
                <a href={`#section-${s.index}`} className="text-sm text-primary hover:underline">
                  {s.heading}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      <div className="flex flex-col gap-3">
        {lesson.blocks.map((b) => (
          <Block key={b.index} block={b} section={sections[b.index] ?? 0} focused={focusBlock === b.index} onSaveBlock={saveBlock} onRevise={(b) => setRevise(b.index)} />
        ))}
      </div>

      <LessonComplete
        lessonId={lesson.id}
        moduleId={lesson.module.id}
        next={lesson.next}
        done={lesson.progress?.status === "completed"}
        choices={lesson.blocks
          .filter((b) => blockText(b).length >= 30)
          .slice(0, 40)
          .map((b) => ({ label: `Paragraph ${b.index + 1}: ${blockText(b).slice(0, 50)}`, source: { type: "lesson" as const, id: lesson.id, blockId: String(b.index) } }))}
      />

      <nav aria-label="Lesson navigation" className="flex justify-between gap-2 border-t border-border pt-3">
        {lesson.previous ? (
          <Link href={`/learn/lessons/${lesson.previous.id}`} className="text-sm font-semibold text-primary">
            ← {lesson.previous.title}
          </Link>
        ) : (
          <span />
        )}
        {lesson.next ? (
          <Link href={`/learn/lessons/${lesson.next.id}`} className="text-sm font-semibold text-primary">
            {lesson.next.title} →
          </Link>
        ) : null}
      </nav>

      {saved ? (
        <div role="status" className="fixed inset-x-4 bottom-4 z-40 flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3 shadow-lg">
          <span className="text-sm text-text">Saved to notes.</span>
          <Link href={saved} className="text-sm font-semibold text-primary">
            Open note
          </Link>
        </div>
      ) : pending && !open ? (
        <div role="region" aria-label="Save selection" className="fixed inset-x-4 bottom-4 z-40 flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3 shadow-lg">
          <span className="line-clamp-2 min-w-0 flex-1 text-sm text-muted">“{pending.quote}”</span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text"
          >
            Save to notes
          </button>
        </div>
      ) : hint ? (
        <p role="status" className="fixed inset-x-4 bottom-4 z-40 rounded-card border border-border bg-surface p-3 text-sm text-muted shadow-lg">
          {hint}
        </p>
      ) : null}

      {revise !== null ? (
        <AddToRevisionDialog open onClose={() => setRevise(null)} choices={[{ label: `Paragraph ${revise + 1}`, source: { type: "lesson", id: lesson.id, blockId: String(revise) } }]} />
      ) : null}

      {selection ? (
        <SaveToNotesDialog
          open={open}
          selection={selection}
          onClose={() => {
            setOpen(false);
            setPending(null);
          }}
          onSaved={(r) => setSaved(r.openUrl)}
        />
      ) : null}
    </article>
  );
}
