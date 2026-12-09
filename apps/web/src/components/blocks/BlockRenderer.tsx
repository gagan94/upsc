import { Fragment, type ReactNode } from "react";
import { blockText, segmentText, validHighlights } from "@/lib/blocks";
import type { Block, Highlight } from "@/lib/types";

function marked(text: string, base: number, ranges: { start: number; end: number }[]): ReactNode {
  const local = ranges
    .map((r) => ({ start: r.start - base, end: r.end - base }))
    .filter((r) => r.start >= 0 && r.end <= text.length);
  return segmentText(text, local).map((s, i) =>
    s.marked ? (
      <mark key={i} className="rounded bg-warning/30 px-0.5 text-text">
        {s.text}
      </mark>
    ) : (
      <Fragment key={i}>{s.text}</Fragment>
    ),
  );
}

/**
 * Renders article blocks as React nodes (never HTML). Each block carries `data-block-id`, and its
 * textContent equals the API's block text (list items are joined by "\n"), so highlight and
 * selection offsets line up with the server's.
 */
export function BlockRenderer({
  blocks,
  highlights = [],
  renderBlock,
}: {
  blocks: Block[];
  highlights?: Highlight[];
  renderBlock?: (block: Block, node: ReactNode) => ReactNode;
}) {
  return (
    <div className="space-y-4 text-base leading-7 text-text">
      {blocks.map((b) => {
        const ranges = validHighlights(b, highlights);
        let node: ReactNode;
        if (b.type === "heading") {
          const Tag = b.level === 3 ? "h3" : "h2";
          node = (
            <Tag data-block-id={b.id} className={b.level === 3 ? "text-lg font-semibold" : "text-xl font-bold"}>
              {marked(blockText(b), 0, ranges)}
            </Tag>
          );
        } else if (b.type === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          let base = 0;
          node = (
            <Tag data-block-id={b.id} className={`${b.ordered ? "list-decimal" : "list-disc"} space-y-1 pl-6`}>
              {(b.items ?? []).map((item, i) => {
                const at = base;
                base += item.length + 1;
                return (
                  <Fragment key={i}>
                    {i > 0 ? "\n" : null}
                    <li>{marked(item, at, ranges)}</li>
                  </Fragment>
                );
              })}
            </Tag>
          );
        } else if (b.type === "quote") {
          node = (
            <blockquote data-block-id={b.id} className="border-l-4 border-border pl-4 italic text-muted">
              {marked(blockText(b), 0, ranges)}
            </blockquote>
          );
        } else {
          node = (
            <p data-block-id={b.id}>{marked(blockText(b), 0, ranges)}</p>
          );
        }
        return <Fragment key={b.id}>{renderBlock ? renderBlock(b, node) : node}</Fragment>;
      })}
    </div>
  );
}
