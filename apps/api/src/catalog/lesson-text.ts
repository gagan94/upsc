import { chunkText } from '../notes/units';

export interface LessonBlockText {
  /** Index of the block inside the lesson's body. Stable while the lesson is unchanged. */
  blockIndex: number;
  text: string;
}
export interface LessonSection {
  /** 0-based; a section starts at each heading. Text before the first heading is section 0 with no heading. */
  index: number;
  heading: string | null;
  blocks: LessonBlockText[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Plain text of one lesson block: a list gives its title and items on separate lines, any other block its `text`. */
export function blockText(b: unknown): string {
  if (!b || typeof b !== 'object') return '';
  const o = b as Record<string, unknown>;
  if (o.type === 'list') {
    const items = Array.isArray(o.items) ? o.items.map(str).filter(Boolean) : [];
    return [str(o.title), ...items].filter(Boolean).join('\n');
  }
  return str(o.text);
}

/** Splits a lesson body into its sections (each heading starts one), keeping the block index of every piece of text. */
export function lessonSections(bodyBlocks: unknown): LessonSection[] {
  const blocks = Array.isArray(bodyBlocks) ? bodyBlocks : [];
  const out: LessonSection[] = [];
  let current: LessonSection | null = null;
  blocks.forEach((b, blockIndex) => {
    const isHeading = !!b && typeof b === 'object' && (b as Record<string, unknown>).type === 'heading';
    if (isHeading) {
      current = { index: out.length, heading: str((b as Record<string, unknown>).text) || null, blocks: [] };
      out.push(current);
    } else if (!current) {
      current = { index: out.length, heading: null, blocks: [] };
      out.push(current);
    }
    const text = blockText(b);
    if (text && current) current.blocks.push({ blockIndex, text });
  });
  return out;
}

/** The searchable pieces of a lesson body: one per line of every block, tagged with its section. */
export function lessonPieces(bodyBlocks: unknown): { sectionIndex: number; sectionHeading: string | null; blockIndex: number; text: string }[] {
  const pieces: { sectionIndex: number; sectionHeading: string | null; blockIndex: number; text: string }[] = [];
  for (const s of lessonSections(bodyBlocks)) {
    for (const b of s.blocks)
      for (const text of chunkText(b.text)) pieces.push({ sectionIndex: s.index, sectionHeading: s.heading, blockIndex: b.blockIndex, text });
  }
  return pieces;
}
