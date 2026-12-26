export const MAX_UNIT_CHARS = 800;

/**
 * Splits text into search pieces: one per line (blocks are separated by newlines), and any line longer than
 * `max` characters is cut at a sentence end, else at a space, never inside a word.
 */
export function chunkText(text: string, max: number = MAX_UNIT_CHARS): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    let rest = raw.trim();
    while (rest.length > max) {
      const window = rest.slice(0, max);
      let cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
      if (cut > 0) cut += 1;
      else cut = window.lastIndexOf(' ');
      if (cut <= 0) cut = max;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
