import { clozeOf, draftsFromText, pickBlank, sentencesOf } from './suggester';

describe('suggester', () => {
  it('keeps whole sentences of a useful length', () => {
    const t =
      'Short one. The Constituent Assembly framed the Constitution between December 1946 and November 1949.\nDr B. R. Ambedkar chaired the Drafting Committee, which reviewed drafts.';
    expect(sentencesOf(t)).toEqual([
      'The Constituent Assembly framed the Constitution between December 1946 and November 1949.',
      'Dr B. R. Ambedkar chaired the Drafting Committee, which reviewed drafts.',
    ]);
    expect(sentencesOf('x'.repeat(301))).toEqual([]);
    expect(sentencesOf('')).toEqual([]);
  });

  it('hides a number first, then a capitalised term, then the longest long word', () => {
    expect(pickBlank('The Constitution came into force on 26 January 1950 in India.')).toBe('26');
    expect(pickBlank('The Preamble states the ideals of the Constitution clearly.')).toBe('Preamble');
    expect(pickBlank('the monsoon is a seasonal reversal of winds over land')).toBe('reversal');
    expect(pickBlank('it is a big old one to be')).toBeNull();
    expect(pickBlank('Hello is a very odd way to be')).toBeNull();
  });

  it('is deterministic', () => {
    const s = 'The Preamble states the ideals of the Constitution clearly.';
    expect(pickBlank(s)).toBe(pickBlank(s));
    expect(clozeOf(s)).toEqual(clozeOf(s));
  });

  it('builds a cloze with the blank in place and the answer plus full sentence on the back', () => {
    expect(clozeOf('The Preamble states the ideals of the Constitution clearly.')).toEqual({
      front: 'The _____ states the ideals of the Constitution clearly.',
      back: 'Preamble\n\nThe Preamble states the ideals of the Constitution clearly.',
    });
    expect(clozeOf('it is a big old one to be')).toBeNull();
  });

  it('makes one recall question and at most two blanks, with stable keys', () => {
    const text =
      'The Constituent Assembly framed the Constitution in 1949. The President is the constitutional head of the Union executive. The Supreme Court is the apex court with original jurisdiction.';
    const d = draftsFromText({ text, keyBase: 'note_source:abc', prompt: 'What does this passage say?' });
    expect(d.map((x) => x.key)).toEqual(['note_source:abc:qa', 'note_source:abc:c1', 'note_source:abc:c2']);
    expect(d[0]).toMatchObject({ type: 'qa', front: 'What does this passage say?', back: text });
    expect(d[1].front).toContain('_____');
    expect(draftsFromText({ text, keyBase: 'note_source:abc', prompt: 'p' }).map((x) => x.key)).toEqual(d.map((x) => x.key));
  });

  it('gives only the recall question when there is no usable sentence, and nothing for empty text', () => {
    expect(draftsFromText({ text: 'Short.', keyBase: 'k', prompt: 'p' })).toHaveLength(1);
    expect(draftsFromText({ text: '   ', keyBase: 'k', prompt: 'p' })).toEqual([]);
  });

  it('trims a very long answer to 600 characters', () => {
    const d = draftsFromText({ text: 'word '.repeat(400), keyBase: 'k', prompt: 'p' });
    expect(d[0].back.length).toBeLessThanOrEqual(600);
    expect(d[0].back.endsWith('…')).toBe(true);
  });
});
