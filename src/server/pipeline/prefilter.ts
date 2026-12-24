import { getConfig, type AppConfig } from '../config.js';
import { compileAdPattern } from '../../shared/adPatterns.js';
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

/** What the prefilter works out about a post's text and nothing but it, kept by whoever replays it. */
export interface PostFacts {
  letters?: { count: number; linked: boolean };
  normalized?: string;
  hash?: [number, number];
}

export interface PrefilterCache {
  factsOf(post: NewPost): PostFacts;
  /** Whether the pattern matches the post's text, for a pattern that was tested beforehand. */
  matches?(pattern: string, post: NewPost): boolean | undefined;
}

const FRESH: PrefilterCache = { factsOf: () => ({}) };

/** The hashes of the posts that were kept, side by side, so that comparing with all of them is cheap. */
class Seen {
  private exact = new Set<string>();
  private lo = new Int32Array(1024);
  private hi = new Int32Array(1024);
  private size = 0;

  has(normalized: string): boolean {
    return this.exact.has(normalized);
  }

  near(hash: [number, number], maxDistance: number): boolean {
    const [a, b] = hash;
    const { lo, hi, size } = this;
    // `hamming`, written out: a preview of thousands of posts spends its time here. `| 0` keeps the numbers in 32 bits, which is faster.
    for (let i = 0; i < size; i++) {
      let v = a ^ lo[i]!;
      v = (v - ((v >>> 1) & 0x55555555)) | 0;
      v = ((v & 0x33333333) + ((v >>> 2) & 0x33333333)) | 0;
      let w = b ^ hi[i]!;
      w = (w - ((w >>> 1) & 0x55555555)) | 0;
      w = ((w & 0x33333333) + ((w >>> 2) & 0x33333333)) | 0;
      const bytes = ((v + (v >>> 4)) & 0x0f0f0f0f) + ((w + (w >>> 4)) & 0x0f0f0f0f);
      if (Math.imul(bytes, 0x01010101) >>> 24 <= maxDistance) return true;
    }
    return false;
  }

  add(normalized: string, [lo, hi]: [number, number]): void {
    if (this.size === this.lo.length) {
      const grow = (old: Int32Array) => {
        const next = new Int32Array(old.length * 2);
        next.set(old);
        return next;
      };
      this.lo = grow(this.lo);
      this.hi = grow(this.hi);
    }
    this.lo[this.size] = lo;
    this.hi[this.size] = hi;
    this.size++;
    this.exact.add(normalized);
  }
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
  private adRegexes: { pattern: string; re: RegExp }[];
  private seen = new Seen();
  private maxDistance: number;

  constructor(
    private rules: PrefilterRules = prefilterRules(getConfig()),
    private cache: PrefilterCache = FRESH,
  ) {
    const cfg = rules;
    this.adRegexes = [];
    if (cfg.dropAdPatterns) {
      for (const pattern of cfg.adPatterns) {
        try {
          this.adRegexes.push({ pattern, re: compileAdPattern(pattern) });
        } catch (err) {
          console.warn(`[prefilter] ignoring invalid ad pattern "${pattern}":`, (err as Error).message);
        }
      }
    }
    this.maxDistance = Math.max(0, Math.round((1 - cfg.nearDuplicateThreshold) * cfg.simhashBits));
  }

  /** Forget everything learned about duplicates (one instance per run). */
  reset(): void {
    this.seen = new Seen();
  }

  /** Per-post checks that need no cross-post state. */
  private staticCheck(post: NewPost): PrefilterVerdict {
    const cfg = this.rules;
    const text = post.text ?? '';
    if (text.trim() === '') return { keep: false, reason: 'no_text' };

    const facts = this.cache.factsOf(post);
    facts.letters ??= { count: text.replace(URL_RE, ' ').replace(/[^\p{L}\p{N}]/gu, '').length, linked: hasUrl(text) };
    const { count, linked } = facts.letters;

    if (count === 0) {
      return { keep: false, reason: linked ? 'link_only' : 'emoji_or_punctuation_only' };
    }
    if (cfg.dropLinkOnly && linked && count < cfg.linkOnlyMinLetters) return { keep: false, reason: 'link_only' };
    if (count < cfg.minTextLength) return { keep: false, reason: 'too_short' };

    if (cfg.languages.length > 0) {
      const script = detectScript(text, cfg);
      const allowed: string[] = cfg.languages.map((l) => cfg.languageScripts[l.toLowerCase()] ?? 'other');
      if (!allowed.includes(script)) return { keep: false, reason: 'language' };
    }

    if (cfg.dropForwards && post.isForward) return { keep: false, reason: 'forward' };
    if (cfg.minViews > 0 && post.views > 0 && post.views < cfg.minViews) {
      return { keep: false, reason: 'low_views' };
    }
    for (const { pattern, re } of this.adRegexes) {
      if (this.cache.matches?.(pattern, post) ?? re.test(text)) return { keep: false, reason: 'ad_pattern' };
    }
    return { keep: true, reason: null };
  }

  /** Stateful duplicate detection; call only for posts that passed staticCheck. */
  private duplicateCheck(post: NewPost): PrefilterVerdict {
    const facts = this.cache.factsOf(post);
    const normalized = (facts.normalized ??= normalizeText(post.text));
    if (!normalized) return { keep: false, reason: 'no_text' };
    if (this.seen.has(normalized)) return { keep: false, reason: 'duplicate' };
    const hash = (facts.hash ??= simhash(normalized, this.rules.shingles));
    if (this.seen.near(hash, this.maxDistance)) return { keep: false, reason: 'near_duplicate' };
    this.seen.add(normalized, hash);
    return { keep: true, reason: null };
  }

  /**
   * Filter a batch of posts from one channel. Originals are preferred over forwards and
   * popular posts over obscure ones, so the survivor of a duplicate pair is the better source.
   */
  apply<T extends NewPost>(posts: T[]): { verdict: PrefilterVerdict; post: T }[] {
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
