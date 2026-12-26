"use client";

import Highlight from "@tiptap/extension-highlight";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useRef } from "react";
import { SourceExcerptNode } from "@/components/notes/SourceExcerptNode";
import type { NoteDoc, SourceExcerpt } from "@/lib/types";

type ToolKey = "heading" | "bulletList" | "orderedList" | "blockquote" | "bold" | "italic" | "highlight";

const TOOLS: { key: ToolKey; label: string; run: (e: Editor) => void }[] = [
  { key: "heading", label: "Heading", run: (e) => void e.chain().focus().toggleHeading({ level: 2 }).run() },
  { key: "bulletList", label: "Bullet list", run: (e) => void e.chain().focus().toggleBulletList().run() },
  { key: "orderedList", label: "Numbered list", run: (e) => void e.chain().focus().toggleOrderedList().run() },
  { key: "blockquote", label: "Quote", run: (e) => void e.chain().focus().toggleBlockquote().run() },
  { key: "bold", label: "Bold", run: (e) => void e.chain().focus().toggleBold().run() },
  { key: "italic", label: "Italic", run: (e) => void e.chain().focus().toggleItalic().run() },
  { key: "highlight", label: "Highlight", run: (e) => void e.chain().focus().toggleHighlight().run() },
];

/**
 * Only the node and mark types the API accepts are enabled, so pasted content (links, code, underline, …)
 * is reduced to paragraphs, lists, quotes and the three marks.
 */
const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    strike: false,
    horizontalRule: false,
    link: false,
    underline: false,
  }),
  Highlight,
];

const EDITOR_CLASS =
  "min-h-[9rem] rounded-control border border-border bg-surface p-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-primary [&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-4 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_mark]:bg-primary/20";

function Toolbar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }): Record<ToolKey, boolean> => ({
      heading: e?.isActive("heading") ?? false,
      bulletList: e?.isActive("bulletList") ?? false,
      orderedList: e?.isActive("orderedList") ?? false,
      blockquote: e?.isActive("blockquote") ?? false,
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      highlight: e?.isActive("highlight") ?? false,
    }),
  });
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1">
      {TOOLS.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={active[t.key]}
          onClick={() => t.run(editor)}
          className={`rounded-control border px-3 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary ${active[t.key] ? "border-primary bg-primary text-primary-text" : "border-border bg-surface text-text hover:bg-bg"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Tiptap rich-text editor with the note toolbar. `initialDoc` is read once; remount (key) to load another doc. */
export function RichTextArea({
  initialDoc,
  onChange,
  onBlur,
  excerpts = [],
  highlightedExcerptId = null,
  onReviewExcerpt,
  label = "Note body",
}: {
  initialDoc: NoteDoc;
  onChange: (doc: NoteDoc) => void;
  onBlur?: () => void;
  /** Saved excerpts of this section, shown for the `sourceExcerpt` blocks in the doc. */
  excerpts?: SourceExcerpt[];
  highlightedExcerptId?: string | null;
  onReviewExcerpt?: (sourceId: string) => void;
  label?: string;
}) {
  const live = useRef({ excerpts, highlightedExcerptId, onReviewExcerpt });
  live.current = { excerpts, highlightedExcerptId, onReviewExcerpt };
  const editor = useEditor({
    extensions: [
      ...EXTENSIONS,
      SourceExcerptNode.configure({
        getExcerpt: (id) => live.current.excerpts.find((x) => x.id === id),
        highlightedId: () => live.current.highlightedExcerptId,
        onReview: (id) => live.current.onReviewExcerpt?.(id),
      }),
    ],
    content: initialDoc,
    immediatelyRender: false,
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: EDITOR_CLASS } },
    onUpdate: ({ editor: e }) => onChange(e.getJSON() as NoteDoc),
    onBlur: () => onBlur?.(),
  });
  return (
    <div className="flex flex-col gap-2">
      {editor ? <Toolbar editor={editor} /> : <div role="toolbar" aria-label="Formatting" />}
      <EditorContent editor={editor} />
    </div>
  );
}
