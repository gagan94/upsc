import { z } from 'zod';
import type { NoteDoc, NoteNode } from '../db/schema/notes';

export const MAX_DOC_CHARS = 200_000;
const MAX_DEPTH = 8;

const markSchema = z.object({ type: z.enum(['bold', 'italic', 'highlight']) }).strict();

const BLOCK_TYPES = ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote'] as const;

/** Total text length of a node tree. */
function textLength(n: NoteNode): number {
  return (n.text?.length ?? 0) + (n.content ?? []).reduce((sum, c) => sum + textLength(c), 0);
}

const nodeSchema: z.ZodType<NoteNode, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.union([
    z
      .object({
        type: z.literal('text'),
        text: z.string().max(MAX_DOC_CHARS),
        marks: z.array(markSchema).max(3).optional(),
      })
      .strict(),
    z.object({ type: z.literal('hardBreak') }).strict(),
    // A saved excerpt: read-only atom whose text and provenance live in `note_sources` (never trusted from the client).
    z
      .object({
        type: z.literal('sourceExcerpt'),
        attrs: z.object({ sourceId: z.string().uuid() }).strict(),
      })
      .strict(),
    z
      .object({
        type: z.enum(BLOCK_TYPES),
        attrs: z
          .object({
            level: z.number().int().min(1).max(3).optional(),
            start: z.number().int().optional(),
            // Tiptap writes `type: null` on ordered lists.
            type: z.string().max(10).nullable().optional(),
          })
          .strict()
          .optional(),
        content: z.array(nodeSchema).optional(),
      })
      .strict(),
  ]),
) as z.ZodType<NoteNode, z.ZodTypeDef, unknown>;

function depth(n: NoteNode): number {
  return 1 + Math.max(0, ...(n.content ?? []).map(depth));
}

export const noteDocSchema: z.ZodType<NoteDoc, z.ZodTypeDef, unknown> = z
  .object({ type: z.literal('doc'), content: z.array(nodeSchema).max(2000) })
  .strict()
  .refine((d) => d.content.reduce((s, n) => s + textLength(n), 0) <= MAX_DOC_CHARS, 'Note is too long')
  .refine((d) => d.content.every((n) => depth(n) <= MAX_DEPTH), 'Note is nested too deeply');

export const emptyDoc = (): NoteDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph' }],
});

const BLOCKS = new Set<string>(BLOCK_TYPES);

/** Plain text of a doc: blocks separated by newlines (what search indexes). */
export function docToText(doc: NoteDoc): string {
  const lines: string[] = [];
  const walk = (n: NoteNode, line: string[]): void => {
    if (n.type === 'text') line.push(n.text ?? '');
    else if (n.type === 'hardBreak') line.push(' ');
    else if (BLOCKS.has(n.type)) {
      const isLeafBlock = !(n.content ?? []).some((c) => BLOCKS.has(c.type));
      if (isLeafBlock) {
        const mine: string[] = [];
        (n.content ?? []).forEach((c) => walk(c, mine));
        const text = mine.join('').trim();
        if (text) lines.push(text);
      } else (n.content ?? []).forEach((c) => walk(c, line));
    }
  };
  doc.content.forEach((n) => walk(n, []));
  return lines.join('\n');
}

/** Ids of the saved excerpts a doc contains, in order. */
export function excerptIds(doc: NoteDoc): string[] {
  const ids: string[] = [];
  const walk = (n: NoteNode): void => {
    if (n.type === 'sourceExcerpt' && typeof n.attrs?.sourceId === 'string') ids.push(n.attrs.sourceId);
    (n.content ?? []).forEach(walk);
  };
  doc.content.forEach(walk);
  return ids;
}

const isEmptyParagraph = (n: NoteNode | undefined): boolean =>
  n?.type === 'paragraph' && !(n.content ?? []).some((c) => (c.text ?? '') !== '' || c.type !== 'text');

/** Appends nodes to the end of a doc, keeping one empty paragraph after them so the user can keep typing. */
export function appendNodes(doc: NoteDoc, nodes: NoteNode[]): NoteDoc {
  const content = [...doc.content];
  while (isEmptyParagraph(content[content.length - 1])) content.pop();
  return {
    type: 'doc',
    content: [...content, ...nodes, { type: 'paragraph' }],
  };
}

/** Removes every excerpt block that points at `sourceId`. */
export function removeExcerpt(doc: NoteDoc, sourceId: string): NoteDoc {
  const keep = (n: NoteNode): boolean => !(n.type === 'sourceExcerpt' && n.attrs?.sourceId === sourceId);
  const walk = (n: NoteNode): NoteNode => (n.content ? { ...n, content: n.content.filter(keep).map(walk) } : n);
  const content = doc.content.filter(keep).map(walk);
  return {
    type: 'doc',
    content: content.length ? content : [{ type: 'paragraph' }],
  };
}

/** Copy of a doc with every excerpt's sourceId replaced via `map` (used when duplicating a note). */
export function remapExcerpts(doc: NoteDoc, map: Map<string, string>): NoteDoc {
  const walk = (n: NoteNode): NoteNode => {
    if (n.type === 'sourceExcerpt' && typeof n.attrs?.sourceId === 'string')
      return {
        ...n,
        attrs: {
          ...n.attrs,
          sourceId: map.get(n.attrs.sourceId) ?? n.attrs.sourceId,
        },
      };
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  return { type: 'doc', content: doc.content.map(walk) };
}
