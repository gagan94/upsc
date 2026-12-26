import { parseWordQuery } from './word-query';

describe('parseWordQuery', () => {
  it('matches each word as a whole word or a word start, all words required', () => {
    expect(parseWordQuery('Ambed')?.simple).toBe('ambed:*');
    expect(parseWordQuery('reform limits')?.simple).toBe('reform:* & limits:*');
  });

  it('keeps words in quotes together as a phrase', () => {
    expect(parseWordQuery('"purpose institutions" limits')?.simple).toBe('(purpose <-> institutions:*) & limits:*');
  });

  it('keeps short words such as "of" and "act"', () => {
    expect(parseWordQuery('of')?.terms).toEqual(['of']);
    expect(parseWordQuery('act')?.simple).toBe('act:*');
  });

  it('drops punctuation and tsquery syntax so the text is always safe', () => {
    expect(parseWordQuery("a'; DROP TABLE x; -- & | ! ( ) :*")?.simple).toBe('a:* & drop:* & table:* & x:*');
    expect(parseWordQuery('& | ! ()')).toBeNull();
    expect(parseWordQuery('   ')).toBeNull();
  });

  it('handles non-English letters and digits', () => {
    expect(parseWordQuery('Article 19')?.terms).toEqual(['article', '19']);
    expect(parseWordQuery('संविधान')?.terms).toEqual(['संविधान']);
  });

  it('uses at most 8 words', () => {
    expect(parseWordQuery('a b c d e f g h i j')?.terms).toHaveLength(8);
  });
});
