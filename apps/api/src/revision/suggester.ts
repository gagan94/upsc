import { createHash } from 'crypto';

/** One proposed card. `key` is stable for the same source and rule, so the same passage never becomes two cards. */
export interface DraftCard {
  key: string;
  type: 'qa' | 'cloze' | 'mistake';
  front: string;
  back: string;
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const BLANK = '_____';
export const MAX_CLOZE_DRAFTS = 2;
const MIN_SENTENCE = 30;
const MAX_SENTENCE = 300;
const MAX_BACK = 600;

/** Whole sentences of a text that are a sensible length for a fill-in-the-blank card. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])(?<!\b(?:[A-Z]|Dr|Mr|Mrs|Ms|St|vs|No|Art)\.)\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= MIN_SENTENCE && s.length <= MAX_SENTENCE);
}

const clean = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/**
 * The part of a sentence to hide: a number or year if there is one, else a capitalised term that is not the first word,
 * else the longest word of six letters or more. Deterministic: the same sentence always gives the same blank.
 */
export function pickBlank(sentence: string): string | null {
  const num = sentence.match(/\b\d[\d,.]*\d\b|\b\d\b/);
  if (num) return num[0];
  const words = sentence.split(' ');
  const capital = words
    .slice(1)
    .map(clean)
    .find((w) => /^\p{Lu}[\p{L}]{3,}$/u.test(w));
  if (capital) return capital;
  const longest = words
    .map(clean)
    .filter((w) => /^\p{L}{6,}$/u.test(w))
    .sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0];
  return longest ?? null;
}

export function clozeOf(sentence: string): { front: string; back: string } | null {
  const blank = pickBlank(sentence);
  if (!blank) return null;
  const at = sentence.indexOf(blank);
  const front = `${sentence.slice(0, at)}${BLANK}${sentence.slice(at + blank.length)}`;
  return { front, back: `${blank}\n\n${sentence}` };
}

/** Proposed cards for a piece of text: one recall question plus up to two fill-in-the-blanks from its sentences. */
export function draftsFromText(input: { text: string; keyBase: string; prompt: string }): DraftCard[] {
  const text = input.text.trim();
  if (!text) return [];
  const out: DraftCard[] = [
    { key: `${input.keyBase}:qa`, type: 'qa', front: input.prompt, back: text.length > MAX_BACK ? `${text.slice(0, MAX_BACK - 1).trimEnd()}…` : text },
  ];
  let n = 0;
  for (const s of sentencesOf(text)) {
    if (n >= MAX_CLOZE_DRAFTS) break;
    const c = clozeOf(s);
    if (!c) continue;
    n += 1;
    out.push({ key: `${input.keyBase}:c${n}`, type: 'cloze', ...c });
  }
  return out;
}
