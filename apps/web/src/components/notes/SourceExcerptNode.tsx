"use client";

import { mergeAttributes, Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { SourceExcerptCard } from "@/components/notes/SourceExcerptCard";
import type { SourceExcerpt } from "@/lib/types";

export interface SourceExcerptOptions {
  /** The saved excerpt a block points at (the editor never holds the quote itself). */
  getExcerpt: (sourceId: string) => SourceExcerpt | undefined;
  /** The excerpt to draw attention to (deep link). */
  highlightedId: () => string | null;
  onReview: (sourceId: string) => void;
}

function ExcerptView({ node, extension, deleteNode, editor }: NodeViewProps) {
  const opts = extension.options as SourceExcerptOptions;
  const sourceId = String(node.attrs.sourceId ?? "");
  const excerpt = opts.getExcerpt(sourceId);
  return (
    <NodeViewWrapper contentEditable={false}>
      {excerpt ? (
        <SourceExcerptCard
          excerpt={excerpt}
          highlighted={opts.highlightedId() === sourceId}
          onReview={() => opts.onReview(sourceId)}
          onRemove={editor.isEditable ? () => deleteNode() : undefined}
        />
      ) : (
        <p className="my-2 rounded-card border border-border bg-bg p-3 text-sm text-muted">This saved excerpt is not available.</p>
      )}
    </NodeViewWrapper>
  );
}

/**
 * A saved excerpt inside a section: a read-only block that only stores `sourceId`; the quote and where it came
 * from come from the server (`note_sources`), so a note can never claim a quote the lesson does not contain.
 */
export const SourceExcerptNode = Node.create<SourceExcerptOptions>({
  name: "sourceExcerpt",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() {
    return { getExcerpt: () => undefined, highlightedId: () => null, onReview: () => undefined };
  },
  addAttributes() {
    return { sourceId: { default: null } };
  },
  parseHTML() {
    return [{ tag: "div[data-source-excerpt]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-source-excerpt": "" }, HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ExcerptView);
  },
});
