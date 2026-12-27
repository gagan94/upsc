// Neutral (no "use client"): shared by server pages and client components.
import type { LessonBlock } from "./types";

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Plain text of a lesson block, built exactly as the server builds it: a list is its title and items on separate lines. */
export function blockText(b: Pick<LessonBlock, "type" | "text" | "title" | "items">): string {
  if (b.type === "list") {
    const items = Array.isArray(b.items) ? b.items.map(clean).filter(Boolean) : [];
    return [clean(b.title), ...items].filter(Boolean).join("\n");
  }
  return clean(b.text);
}

/** The lesson section (0-based) each block belongs to: a heading starts a section; text before the first heading is section 0. */
export function sectionOfEachBlock(blocks: Pick<LessonBlock, "type">[]): number[] {
  let n = -1;
  return blocks.map((b) => {
    if (b.type === "heading") n += 1;
    else if (n < 0) n = 0;
    return n;
  });
}
