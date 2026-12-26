import { chunkText, MAX_UNIT_CHARS } from './units';

describe('chunkText', () => {
  it('keeps one piece per line and drops empty lines', () => {
    expect(chunkText('First line\n\n  Second line  \n')).toEqual(['First line', 'Second line']);
  });

  it('returns nothing for empty text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('  \n ')).toEqual([]);
  });

  it('cuts a long line at a sentence end and never inside a word', () => {
    const sentence = 'Reforms were studied through purpose and limits. ';
    const long = sentence.repeat(40).trim();
    const pieces = chunkText(long);
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) {
      expect(p.length).toBeLessThanOrEqual(MAX_UNIT_CHARS);
      expect(p.endsWith('.')).toBe(true);
    }
    expect(pieces.join(' ')).toBe(long);
  });

  it('cuts at a space when there is no sentence end, and keeps every word', () => {
    const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
    const pieces = chunkText(long, 100);
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(100);
    expect(pieces.join(' ')).toBe(long);
  });

  it('hard-cuts a single word longer than the limit', () => {
    const pieces = chunkText('x'.repeat(250), 100);
    expect(pieces.map((p) => p.length)).toEqual([100, 100, 50]);
  });
});
