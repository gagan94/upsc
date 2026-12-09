import { blocksToText, normaliseBody, readMinutes } from './blocks';

describe('normaliseBody', () => {
  it('splits paragraphs, headings and lists and assigns stable ids', () => {
    const b = normaliseBody({ text: 'First para\nstill first\n\n## Heading\n\n- a\n- b\n\nLast' });
    expect(b.map((x) => x.type)).toEqual(['paragraph', 'heading', 'list', 'paragraph']);
    expect(b.map((x) => x.id)).toEqual(['b1', 'b2', 'b3', 'b4']);
    expect(b[0].text).toBe('First para still first');
    expect(b[2].items).toEqual(['a', 'b']);
  });
  it('re-ids supplied blocks', () => {
    const b = normaliseBody({ blocks: [{ id: 'x', type: 'paragraph', text: 'hi' }] });
    expect(b[0].id).toBe('b1');
  });
  it('blocksToText joins block text', () => {
    expect(blocksToText(normaliseBody({ text: 'a\n\n- x\n- y' }))).toBe('a\n\nx\ny');
  });
  it('readMinutes of 1000 words is 5', () => {
    expect(readMinutes(Array(1000).fill('w').join(' '))).toBe(5);
    expect(readMinutes('')).toBe(1);
  });
});
