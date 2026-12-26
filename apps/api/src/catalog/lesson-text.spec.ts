import { lessonPieces, lessonSections } from './lesson-text';

const body = [
  { type: 'heading', level: 2, text: 'Making of the Constitution' },
  { type: 'paragraph', text: 'The Constituent Assembly framed it.' },
  { type: 'list', style: 'bullet', title: 'Key points', items: ['Adopted in 1949', 'In force 1950'] },
  { type: 'heading', level: 2, text: 'Features' },
  { type: 'paragraph', text: 'Federal in form.' },
];

describe('lessonSections', () => {
  it('starts a section at each heading and keeps block indexes', () => {
    const s = lessonSections(body);
    expect(s.map((x) => [x.index, x.heading, x.blocks.map((b) => b.blockIndex)])).toEqual([
      [0, 'Making of the Constitution', [0, 1, 2]],
      [1, 'Features', [3, 4]],
    ]);
    expect(s[0].blocks[2].text).toBe('Key points\nAdopted in 1949\nIn force 1950');
  });

  it('puts text before the first heading in section 0 with no heading', () => {
    const s = lessonSections([
      { type: 'paragraph', text: 'Intro' },
      { type: 'heading', text: 'H' },
    ]);
    expect(s.map((x) => [x.index, x.heading])).toEqual([
      [0, null],
      [1, 'H'],
    ]);
  });

  it('uses the text of any block that has one, and ignores bad input', () => {
    expect(lessonSections([{ type: 'p', text: 'secret' }, null, 5])[0].blocks).toEqual([{ blockIndex: 0, text: 'secret' }]);
    expect(lessonSections(null)).toEqual([]);
  });
});

describe('lessonPieces', () => {
  it('gives one piece per line with its section', () => {
    const p = lessonPieces(body);
    expect(p.map((x) => [x.sectionIndex, x.text])).toEqual([
      [0, 'Making of the Constitution'],
      [0, 'The Constituent Assembly framed it.'],
      [0, 'Key points'],
      [0, 'Adopted in 1949'],
      [0, 'In force 1950'],
      [1, 'Features'],
      [1, 'Federal in form.'],
    ]);
  });
});
