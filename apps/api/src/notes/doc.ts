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
    z.object({ type: z.literal('text'), text: z.string().max(MAX_DOC_CHARS), marks: z.array(markSchema).max(3).optional() }).strict(),
    z.object({ type: z.literal('hardBreak') }).strict(),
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

export const emptyDoc = (): NoteDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] });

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
