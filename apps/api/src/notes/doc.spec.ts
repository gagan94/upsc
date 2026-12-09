import { docToText, emptyDoc, noteDocSchema } from './doc';

const p = (text: string, marks?: { type: 'bold' | 'italic' | 'highlight' }[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });

describe('noteDocSchema', () => {
  it('accepts headings, lists, quotes and marks', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Federalism' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [p('Union list', [{ type: 'bold' }])] }] },
        { type: 'blockquote', content: [p('Article 1', [{ type: 'highlight' }])] },
      ],
    };
    expect(noteDocSchema.safeParse(doc).success).toBe(true);
    expect(noteDocSchema.safeParse(emptyDoc()).success).toBe(true);
  });

  it('accepts what Tiptap writes for ordered lists and headings', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H' }] },
        { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
      ],
    };
    expect(noteDocSchema.safeParse(doc).success).toBe(true);
  });

  it('rejects unknown node types, unknown marks and extra keys', () => {
    expect(noteDocSchema.safeParse({ type: 'doc', content: [{ type: 'script', content: [] }] }).success).toBe(false);
    expect(noteDocSchema.safeParse({ type: 'doc', content: [p('x', [{ type: 'link' } as never])] }).success).toBe(false);
    expect(noteDocSchema.safeParse({ type: 'doc', content: [], extra: 1 }).success).toBe(false);
  });

  it('rejects a doc over 200,000 characters', () => {
    expect(noteDocSchema.safeParse({ type: 'doc', content: [p('a'.repeat(200_001))] }).success).toBe(false);
    expect(noteDocSchema.safeParse({ type: 'doc', content: [p('a'.repeat(200_000))] }).success).toBe(true);
  });
});

describe('docToText', () => {
  it('flattens headings, lists and marks into lines', () => {
    const doc = noteDocSchema.parse({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [p('one')] }, { type: 'listItem', content: [p('two', [{ type: 'italic' }])] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] },
      ],
    });
    expect(docToText(doc)).toBe('Title\none\ntwo\na b');
  });
  it('is empty for an empty doc', () => expect(docToText(emptyDoc())).toBe(''));
});
