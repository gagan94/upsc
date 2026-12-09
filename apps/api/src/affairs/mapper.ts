export type ExamUse = 'prelims' | 'mains' | 'both';

export interface MappedNode {
  slug: string;
  confidence: number;
  origin: 'producer' | 'rule';
  examUse: ExamUse;
}
export interface MapResult {
  nodes: MappedNode[];
  gsPapers: string[];
  examUse: ('prelims' | 'mains')[];
  ignoredSlugs: string[];
}
export interface MapInput {
  title: string;
  summary: string;
  text: string;
  hints?: { gsPapers?: string[]; syllabusSlugs?: string[]; examUse?: ('prelims' | 'mains')[] };
}

/** GS paper label for a syllabus slug, or null when it has none. */
export function paperOfSlug(slug: string): string | null {
  const m = /^mains-gs-(\d)$/.exec(slug);
  if (m) return `GS${m[1]}`;
  if (slug === 'prelims-csat') return 'CSAT';
  if (slug.startsWith('prelims-')) return 'Prelims';
  return null;
}
const sideOf = (slug: string): 'prelims' | 'mains' => (slug.startsWith('mains') ? 'mains' : 'prelims');

export function mapToSyllabus(input: MapInput, keywords: Record<string, string[]>, knownSlugs: Set<string>): MapResult {
  const ignoredSlugs: string[] = [];
  let nodes: MappedNode[] = [];
  const hinted = input.hints?.syllabusSlugs ?? [];
  const valid = hinted.filter((s) => {
    const ok = knownSlugs.has(s);
    if (!ok) ignoredSlugs.push(s);
    return ok;
  });
  if (valid.length > 0) {
    nodes = valid.map((slug) => ({ slug, confidence: 0.9, origin: 'producer', examUse: sideOf(slug) }));
  } else {
    const hay = `${input.title}\n${input.summary}\n${input.text}`.toLowerCase();
    const scored = Object.keys(keywords)
      .filter((slug) => knownSlugs.has(slug))
      .sort()
      .map((slug) => {
        const hits = new Set(keywords[slug].filter((k) => hay.includes(k.toLowerCase())));
        return { slug, hits: hits.size };
      })
      .filter((s) => s.hits > 0)
      .sort((a, b) => b.hits - a.hits || a.slug.localeCompare(b.slug))
      .slice(0, 2);
    nodes = scored.map((s) => ({ slug: s.slug, confidence: Math.min(1, s.hits / 3), origin: 'rule', examUse: sideOf(s.slug) }));
  }
  const sides = new Set(nodes.map((n) => n.examUse as 'prelims' | 'mains'));
  const examUse = input.hints?.examUse?.length ? input.hints.examUse : (['prelims', 'mains'] as const).filter((s) => sides.has(s));
  const papers = new Set<string>([...(input.hints?.gsPapers ?? [])]);
  for (const n of nodes) {
    const p = paperOfSlug(n.slug);
    if (p) papers.add(p);
  }
  return { nodes, gsPapers: [...papers], examUse: [...examUse], ignoredSlugs };
}
