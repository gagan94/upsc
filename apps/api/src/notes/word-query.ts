import { sql, SQL } from 'drizzle-orm';

export const MAX_QUERY_WORDS = 8;

export interface WordQuery {
  /** `to_tsquery('simple', …)` text: exact words and word starts, no stop-word removal. */
  simple: string;
  /** `to_tsquery('english', …)` text: stemmed ("reforms" finds "reform"). */
  english: string;
  /** The lower-cased words, for display. */
  terms: string[];
}

const WORD = /[\p{L}\p{M}\p{N}]+/gu;

/**
 * Turns what the user typed into a tsquery. Every word matches as a whole word or as the start of a word
 * (`ambed` finds Ambedkar); all words must appear in the same piece of text; words inside "quotes" must
 * appear next to each other. Returns null when there is nothing to search for.
 * Only letters and digits survive, so the result is safe to pass as a bound parameter.
 */
export function parseWordQuery(raw: string): WordQuery | null {
  const parts: string[] = [];
  const terms: string[] = [];
  const phrases = [...raw.matchAll(/"([^"]*)"/g)];
  const rest = raw.replace(/"[^"]*"/g, ' ');
  const words = (s: string): string[] => (s.toLowerCase().match(WORD) ?? []).slice(0, MAX_QUERY_WORDS);
  const push = (w: string[], phrase: boolean): void => {
    if (!w.length || terms.length >= MAX_QUERY_WORDS) return;
    const room = w.slice(0, MAX_QUERY_WORDS - terms.length);
    terms.push(...room);
    parts.push(
      phrase && room.length > 1 ? `(${room.map((x, i) => (i === room.length - 1 ? `${x}:*` : x)).join(' <-> ')})` : room.map((x) => `${x}:*`).join(' & '),
    );
  };
  for (const p of phrases) push(words(p[1]), true);
  push(words(rest), false);
  if (!parts.length) return null;
  const q = parts.join(' & ');
  return { simple: q, english: q, terms };
}

/** True when a piece of text matches (the same expressions the two GIN indexes are built on). */
export function unitMatches(textCol: SQL, wq: WordQuery): SQL {
  return sql`(to_tsvector('simple', ${textCol}) @@ to_tsquery('simple', ${wq.simple}) OR to_tsvector('english', ${textCol}) @@ to_tsquery('english', ${wq.english}))`;
}

/** Higher is better: exact and prefix word matches count double a stemmed match. */
export function unitRank(textCol: SQL, wq: WordQuery): SQL {
  return sql`(ts_rank(to_tsvector('simple', ${textCol}), to_tsquery('simple', ${wq.simple})) * 2 + ts_rank(to_tsvector('english', ${textCol}), to_tsquery('english', ${wq.english})))`;
}

const HEADLINE = 'StartSel=<<, StopSel=>>, MaxWords=25, MinWords=10, MaxFragments=1';
/** Plain text with `<<` and `>>` around the matched words (never HTML). */
export function unitHeadline(textCol: SQL, wq: WordQuery): SQL {
  return sql`(CASE WHEN to_tsvector('simple', ${textCol}) @@ to_tsquery('simple', ${wq.simple})
      THEN ts_headline('simple', ${textCol}, to_tsquery('simple', ${wq.simple}), ${HEADLINE})
      ELSE ts_headline('english', ${textCol}, to_tsquery('english', ${wq.english}), ${HEADLINE}) END)`;
}
