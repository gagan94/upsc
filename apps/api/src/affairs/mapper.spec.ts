import { readFileSync } from 'fs';
import { join } from 'path';
import { mapToSyllabus } from './mapper';

const kw = JSON.parse(readFileSync(join(__dirname, '../../seed-data/mapping-keywords.json'), 'utf8'));
const known = new Set<string>([...Object.keys(kw), 'prelims-csat']);

describe('mapToSyllabus', () => {
  it('uses producer hints with confidence 0.9 and ignores unknown slugs', () => {
    const r = mapToSyllabus({ title: 't', summary: '', text: '', hints: { syllabusSlugs: ['prelims-polity', 'nope'] } }, kw, known);
    expect(r.nodes).toEqual([{ slug: 'prelims-polity', confidence: 0.9, origin: 'producer', examUse: 'prelims' }]);
    expect(r.ignoredSlugs).toEqual(['nope']);
    expect(r.gsPapers).toEqual(['Prelims']);
  });
  it('maps a polity article by keywords with confidence >= 0.7', () => {
    const r = mapToSyllabus({ title: 'Finance Commission and federal transfers', summary: 'The constitution gives Parliament a role', text: '', hints: undefined }, kw, known);
    expect(r.nodes[0].slug).toBe('prelims-polity');
    expect(r.nodes[0].confidence).toBeGreaterThanOrEqual(0.7);
    expect(r.nodes[0].origin).toBe('rule');
  });
  it('returns no nodes when nothing matches', () => {
    expect(mapToSyllabus({ title: 'Cricket', summary: '', text: 'a match', hints: undefined }, kw, known).nodes).toEqual([]);
  });
  it('is deterministic on ties and keeps at most two nodes', () => {
    const input = { title: 'x', summary: '', text: 'constitution monsoon gdp biodiversity satellite', hints: undefined };
    const a = mapToSyllabus(input, kw, known);
    expect(a.nodes).toHaveLength(2);
    expect(mapToSyllabus(input, kw, known)).toEqual(a);
  });
  it('derives GS papers from mains nodes', () => {
    const r = mapToSyllabus({ title: 'x', summary: '', text: '', hints: { syllabusSlugs: ['mains-gs-2'] } }, kw, known);
    expect(r.gsPapers).toEqual(['GS2']);
    expect(r.examUse).toEqual(['mains']);
  });
});
