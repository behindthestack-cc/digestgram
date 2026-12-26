import { getConfig, type AppConfig } from '../config.js';
import { compileAdPattern } from '../../shared/adPatterns.js';
import type { NewPost } from '../db.js';
import { hamming, normalizeText, PREFILTER_CODE_RULES, simhash } from '../../shared/sameText.js';

export interface PrefilterVerdict {
  keep: boolean;
  reason: string | null;
}

const URL_RE = /\bhttps?:\/\/\S+/gi;

function hasUrl(text: string): boolean {
  return /https?:\/\/\S+/i.test(text);
}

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
