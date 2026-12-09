// Neutral (no "use client"): maps a DOM selection to block-relative character offsets.
export interface SelectionAnchor {
  blockId: string;
  start: number;
  end: number;
  quote: string;
  clipped: boolean;
}

function blockOf(node: Node | null, root: HTMLElement): HTMLElement | null {
  let n: Node | null = node;
  while (n && n !== root) {
    if (n instanceof HTMLElement && n.dataset.blockId) return n;
    n = n.parentNode;
  }
  return null;
}

function offsetIn(block: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(block);
  r.setEnd(node, offset);
  return r.toString().length;
}

/** Offsets are over the block's text content; list items are joined by "\n" by the renderer's data-text. */
export function selectionToAnchor(selection: Selection | null, root: HTMLElement): SelectionAnchor | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const first = blockOf(range.startContainer, root);
  if (!first) return null;
  const last = blockOf(range.endContainer, root);
  const clipped = last !== first;
  const start = offsetIn(first, range.startContainer, range.startOffset);
  const end = clipped ? (first.textContent ?? "").length : offsetIn(first, range.endContainer, range.endOffset);
  if (end <= start) return null;
  const quote = (first.textContent ?? "").slice(start, end);
  if (!quote.trim()) return null;
  return { blockId: first.dataset.blockId!, start, end, quote, clipped };
}

export function quoteMatches(blockText: string, a: Pick<SelectionAnchor, "start" | "end" | "quote">): boolean {
  return blockText.slice(a.start, a.end) === a.quote;
}
