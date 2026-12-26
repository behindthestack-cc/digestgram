// Comparing texts for being the same or nearly the same, and the numbers and lists the prefilter has in
// its code, which say how.

const URL_RE = /\bhttps?:\/\/\S+/gi;

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(URL_RE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LANGUAGE_SCRIPTS: Record<string, 'cyrillic' | 'latin'> = {
  ru: 'cyrillic',
  uk: 'cyrillic',
  be: 'cyrillic',
  bg: 'cyrillic',
  sr: 'cyrillic',
  en: 'latin',
  de: 'latin',
  fr: 'latin',
  es: 'latin',
  it: 'latin',
  pt: 'latin',
  pl: 'latin',
  nl: 'latin',
  tr: 'latin',
};

/**
 * The numbers and lists the prefilter has in its code. They are part of its rules, and a
 * selection's snapshot keeps them, so that a later version can change them and old selections
 * stay explainable.
 */
export const PREFILTER_CODE_RULES = {
  /** A post with a link and fewer letters and digits than this is only the link. */
  linkOnlyMinLetters: 12,
  /** With fewer letters than this a post has no script. */
  scriptMinLetters: 8,
  /** The share of a script a post needs to count as written in it. */
  scriptMinShare: 0.6,
  /** The bits of the hash that near-duplicates are compared by. */
  simhashBits: 64,
  /** The hash is over shingles of `size` words for a text of at least `minWords`, else of one word. */
  shingles: [
    { minWords: 6, size: 3 },
    { minWords: 3, size: 2 },
  ],
  languageScripts: LANGUAGE_SCRIPTS,
};

/** 64-bit simhash over word shingles, returned as two 32-bit halves. */
export function simhash(text: string, shingleRules = PREFILTER_CODE_RULES.shingles): [number, number] {
  const words = text.split(' ').filter(Boolean);
  if (words.length === 0) return [0, 0];
  const size = shingleRules.find((rule) => words.length >= rule.minWords)?.size ?? 1;
  const spaced = words.join(' ');
  const count = Math.max(0, words.length - size + 1);
  /** In how many shingles each bit of the hash is set. */
  const set = new Int32Array(64);
  let start = 0;
  let end = words.slice(0, size).join(' ').length;
  for (let i = 0; i < count; i++) {
    // Two FNV-1a hashes with different seeds, over the shingle where it stands in the text.
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let at = start; at < end; at++) {
      const code = spaced.charCodeAt(at);
      h1 = Math.imul(h1 ^ code, 0x01000193);
      h2 = Math.imul(h2 ^ code, 0x01000193);
    }
    for (let bit = 0; bit < 32; bit++) {
      set[bit]! += (h1 >>> bit) & 1;
      set[bit + 32]! += (h2 >>> bit) & 1;
    }
    start += words[i]!.length + 1;
    end += 1 + (words[i + size]?.length ?? 0);
  }
  let lo = 0;
  let hi = 0;
  for (let bit = 0; bit < 32; bit++) {
    if (set[bit]! * 2 > count) lo |= 1 << bit;
    if (set[bit + 32]! * 2 > count) hi |= 1 << bit;
  }
  return [lo >>> 0, hi >>> 0];
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hamming(a: [number, number], b: [number, number]): number {
  return popcount32(a[0] ^ b[0]) + popcount32(a[1] ^ b[1]);
}
