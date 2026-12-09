import { z } from 'zod';
import type { Block } from '../db/schema';

export const blockSchema = z.object({
  id: z.string().max(20).optional(),
  type: z.enum(['heading', 'paragraph', 'list', 'quote']),
  text: z.string().max(20000).optional(),
  items: z.array(z.string().max(5000)).max(200).optional(),
  ordered: z.boolean().optional(),
  level: z.union([z.literal(2), z.literal(3)]).optional(),
});

export const bodySchema = z.union([
  z.object({ text: z.string().min(1).max(500000) }),
  z.object({ blocks: z.array(blockSchema).min(1).max(1000) }),
]);
export type BodyInput = z.infer<typeof bodySchema>;

/** Plain text becomes blocks: blank-line paragraphs, `## ` headings, `- ` runs as lists. */
function textToBlocks(text: string): Block[] {
  const out: Block[] = [];
  for (const chunk of text.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    let para: string[] = [];
    let list: string[] = [];
    const flushPara = () => {
      if (para.length) out.push({ type: 'paragraph', text: para.join(' ') });
      para = [];
    };
    const flushList = () => {
      if (list.length) out.push({ type: 'list', items: list, ordered: false });
      list = [];
    };
    for (const line of lines) {
      if (line.startsWith('## ')) {
        flushPara();
        flushList();
        out.push({ type: 'heading', level: 2, text: line.slice(3).trim() });
      } else if (line.startsWith('- ')) {
        flushPara();
        list.push(line.slice(2).trim());
      } else {
        flushList();
        para.push(line);
      }
    }
    flushPara();
    flushList();
  }
  return out;
}

/** Normalises either body shape into blocks with stable ids `b1…bn`. */
export function normaliseBody(input: BodyInput): Block[] {
  const blocks = 'text' in input ? textToBlocks(input.text) : input.blocks.map((b) => ({ ...b }) as Block);
  return blocks.map((b, i) => ({ ...b, id: `b${i + 1}` }));
}

export function blockText(b: Block): string {
  return b.type === 'list' ? (b.items ?? []).join('\n') : (b.text ?? '');
}

export function blocksToText(blocks: Block[]): string {
  return blocks.map(blockText).join('\n\n');
}

export function readMinutes(text: string): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(words / 200));
}

export function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}
