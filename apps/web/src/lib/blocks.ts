// Neutral (no "use client"): block text helpers shared with the selection code.
import type { Block, Highlight } from "./types";

export function blockText(b: Block): string {
  return b.type === "list" ? (b.items ?? []).join("\n") : (b.text ?? "");
}

export interface Segment {
  text: string;
  marked: boolean;
}

/** Splits text into plain/marked segments; ranges that overlap or are out of bounds are skipped. */
export function segmentText(text: string, ranges: { start: number; end: number }[]): Segment[] {
  const sorted = [...ranges].filter((r) => r.start >= 0 && r.end > r.start && r.end <= text.length).sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const r of sorted) {
    if (r.start < at) continue;
    if (r.start > at) out.push({ text: text.slice(at, r.start), marked: false });
    out.push({ text: text.slice(r.start, r.end), marked: true });
    at = r.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), marked: false });
  return out.length ? out : [{ text, marked: false }];
}

/** Highlights whose stored quote still matches the block text. */
export function validHighlights(block: Block, highlights: Highlight[]): Highlight[] {
  const text = blockText(block);
  return highlights.filter((h) => h.blockId === block.id && text.slice(h.start, h.end) === h.quote);
}
