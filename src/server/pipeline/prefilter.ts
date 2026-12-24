import { getConfig, type AppConfig } from '../config.js';
import type { NewPost } from '../db.js';

export interface PrefilterVerdict {
  keep: boolean;
  reason: string | null;
}

const URL_RE = /\bhttps?:\/\/\S+/gi;

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(URL_RE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasUrl(text: string): boolean {
  return /https?:\/\/\S+/i.test(text);
}

/**
 * JavaScript's \b only knows ASCII word characters, so \b(розыгрыш) never matches.
 * Replace it with a Unicode-aware boundary assertion.
 */
const UNICODE_BOUNDARY =
  '(?:(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])|(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_]))';

function compileAdPattern(pattern: string): RegExp {
  // Patterns may carry an inline (?i) flag, which JavaScript does not support.
  const source = pattern.replace(/^\(\?i\)/, '').replace(/\\b/g, UNICODE_BOUNDARY);
  try {
    return new RegExp(source, 'iu');
  } catch {
    // Fall back to the pattern as written if it is not valid under the unicode flag.
    return new RegExp(pattern.replace(/^\(\?i\)/, ''), 'i');
  }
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

/** Everything the prefilter decides by. */
export type PrefilterRules = AppConfig['prefilter'] & typeof PREFILTER_CODE_RULES;

export function prefilterRules(config: AppConfig): PrefilterRules {
  return { ...config.prefilter, ...PREFILTER_CODE_RULES };
}

/** Crude script-based language guess: enough for an allow-list of ru/en/uk/de. */
export function detectScript(
  text: string,
  rules: Pick<PrefilterRules, 'scriptMinLetters' | 'scriptMinShare'> = PREFILTER_CODE_RULES,
): 'cyrillic' | 'latin' | 'other' {
  let cyr = 0;
  let lat = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x0400 && code <= 0x052f) || (code >= 0x2de0 && code <= 0x2dff)) cyr++;
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0xc0 && code <= 0x24f)) lat++;
  }
  const total = cyr + lat;
  if (total < rules.scriptMinLetters) return 'other';
  if (cyr / total > rules.scriptMinShare) return 'cyrillic';
  if (lat / total > rules.scriptMinShare) return 'latin';
  return 'other';
}

function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 64-bit simhash over word shingles, returned as two 32-bit halves. */
export function simhash(text: string, shingleRules = PREFILTER_CODE_RULES.shingles): [number, number] {
  const words = text.split(' ').filter(Boolean);
  if (words.length === 0) return [0, 0];
  const size = shingleRules.find((rule) => words.length >= rule.minWords)?.size ?? 1;
  const shingles: string[] = [];
  for (let i = 0; i + size <= words.length; i++) shingles.push(words.slice(i, i + size).join(' '));
  const acc = new Float64Array(64);
  for (const shingle of shingles) {
    const h1 = fnv1a32(shingle, 0x811c9dc5);
    const h2 = fnv1a32(shingle, 0x9e3779b9);
    for (let bit = 0; bit < 32; bit++) {
      acc[bit] += (h1 >>> bit) & 1 ? 1 : -1;
      acc[bit + 32] += (h2 >>> bit) & 1 ? 1 : -1;
    }
  }
  let lo = 0;
  let hi = 0;
  for (let bit = 0; bit < 32; bit++) {
    if (acc[bit] > 0) lo |= 1 << bit;
    if (acc[bit + 32] > 0) hi |= 1 << bit;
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

/**
 * Stage 1: cheap, deterministic, no network. Removes empty/link-only/emoji-only posts,
 * ads matching configured patterns, posts outside the language allow-list, low-view posts,
 * and near-duplicates across the whole bubble.
 */
export class Prefilter {
  private adRegexes: RegExp[];
  private seen = new Map<string, [number, number]>();
  private maxDistance: number;

  constructor(private rules: PrefilterRules = prefilterRules(getConfig())) {
    const cfg = rules;
    this.adRegexes = [];
    if (cfg.dropAdPatterns) {
      for (const pattern of cfg.adPatterns) {
        try {
          this.adRegexes.push(compileAdPattern(pattern));
        } catch (err) {
          console.warn(`[prefilter] ignoring invalid ad pattern "${pattern}":`, (err as Error).message);
        }
      }
    }
    this.maxDistance = Math.max(0, Math.round((1 - cfg.nearDuplicateThreshold) * cfg.simhashBits));
  }

  /** Forget everything learned about duplicates (one instance per run). */
  reset(): void {
    this.seen.clear();
  }

  /** Per-post checks that need no cross-post state. */
  private staticCheck(post: NewPost): PrefilterVerdict {
    const cfg = this.rules;
    const text = post.text ?? '';
    if (text.trim() === '') return { keep: false, reason: 'no_text' };

    const letters = text
      .replace(URL_RE, ' ')
      .replace(/[^\p{L}\p{N}]/gu, '');
    const linked = hasUrl(text);

    if (letters.length === 0) {
      return { keep: false, reason: linked ? 'link_only' : 'emoji_or_punctuation_only' };
    }
    if (cfg.dropLinkOnly && linked && letters.length < cfg.linkOnlyMinLetters) return { keep: false, reason: 'link_only' };
    if (letters.length < cfg.minTextLength) return { keep: false, reason: 'too_short' };

    if (cfg.languages.length > 0) {
      const script = detectScript(text, cfg);
      const allowed: string[] = cfg.languages.map((l) => cfg.languageScripts[l.toLowerCase()] ?? 'other');
      if (!allowed.includes(script)) return { keep: false, reason: 'language' };
    }

    if (cfg.dropForwards && post.isForward) return { keep: false, reason: 'forward' };
    if (cfg.minViews > 0 && post.views > 0 && post.views < cfg.minViews) {
      return { keep: false, reason: 'low_views' };
    }
    for (const re of this.adRegexes) {
      if (re.test(text)) return { keep: false, reason: 'ad_pattern' };
    }
    return { keep: true, reason: null };
  }

  /** Stateful duplicate detection; call only for posts that passed staticCheck. */
  private duplicateCheck(post: NewPost): PrefilterVerdict {
    const normalized = normalizeText(post.text);
    if (!normalized) return { keep: false, reason: 'no_text' };
    const exact = normalized;
    if (this.seen.has(exact)) return { keep: false, reason: 'duplicate' };
    const hash = simhash(normalized, this.rules.shingles);
    for (const [lo, hi] of this.seen.values()) {
      if (hamming(hash, [lo, hi]) <= this.maxDistance) return { keep: false, reason: 'near_duplicate' };
    }
    this.seen.set(exact, hash);
    return { keep: true, reason: null };
  }

  /**
   * Filter a batch of posts from one channel. Originals are preferred over forwards and
   * popular posts over obscure ones, so the survivor of a duplicate pair is the better source.
   */
  apply(posts: NewPost[]): { verdict: PrefilterVerdict; post: NewPost }[] {
    const ordered = [...posts].sort((a, b) => {
      if (a.isForward !== b.isForward) return a.isForward ? 1 : -1;
      if (b.views !== a.views) return b.views - a.views;
      return b.date - a.date;
    });
    return ordered.map((post) => {
      const stat = this.staticCheck(post);
      if (!stat.keep) return { verdict: stat, post };
      return { verdict: this.duplicateCheck(post), post };
    });
  }
}
