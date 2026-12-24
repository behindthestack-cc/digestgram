// The examples of a scope check: the left-out posts that match, the best first, spread over channels
// and without two of nearly the same text. A quote is the post's text cut by code; no model writes one.

import { normalise } from '../../shared/normalise.js';
import { markedRanges, type SearchQuery } from '../../shared/searchQuery.js';
import type { ScopeExample } from '../../shared/scopeSearch.js';
import { hamming, simhash } from '../pipeline/prefilter.js';
import { searchTerm } from './words.js';

export interface MatchingPost {
  postId: number;
  channel: string;
  date: number;
  url: string | null;
  probability: number;
  text: string;
  /** The second model says it matches (#147): those stand first. */
  confirmed?: boolean;
}

/** How much of a post is shown before the word and in all: a few lines. */
const BEFORE = 120;
const SHOWN = 320;
/** Texts whose hashes differ in so few of their 64 bits are nearly the same. */
const NEARLY = 8;

let graphemes: Intl.Segmenter | undefined;

/** The nearest place at or before `at` where a sign begins. */
const signStart = (text: string, at: number): number =>
  at >= text.length ? text.length : (graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })).segment(text).containing(at)!.index;

function cut(text: string, words: string[]): Pick<ScopeExample, 'parts' | 'cutBefore' | 'cutAfter'> {
  // One word at a time: a word is one part of a text, whatever characters it holds.
  const ranges = words
    .flatMap((word) => markedRanges(text, { terms: [searchTerm(word)] } satisfies SearchQuery))
    .sort((a, b) => a[0] - b[0]);
  const first = ranges[0]?.[0] ?? 0;
  let start = signStart(text, Math.max(0, first - BEFORE));
  // Not in the middle of a word, when one begins before the found place.
  const space = start > 0 ? text.slice(start, first).search(/\s/) : -1;
  if (space >= 0) start += space + 1;
  let end = signStart(text, start + SHOWN);
  const lastSpace = end < text.length ? text.slice(0, end).search(/\s\S*$/) : -1;
  if (lastSpace > (ranges[0]?.[1] ?? start)) end = lastSpace;

  const parts: ScopeExample['parts'] = [];
  let at = start;
  for (const [from, to] of ranges) {
    const a = Math.max(from, at);
    const b = Math.min(to, end);
    if (a >= b) continue;
    if (a > at) parts.push({ text: text.slice(at, a), mark: false });
    parts.push({ text: text.slice(a, b), mark: true });
    at = b;
  }
  if (at < end) parts.push({ text: text.slice(at, end), mark: false });
  return { parts, cutBefore: start > 0, cutAfter: end < text.length };
}

export function examplesOf(posts: MatchingPost[], words: string[], most: number): ScopeExample[] {
  // By probability in tenths, so that posts that are about as good take turns between their channels.
  const open = [...posts].sort((a, b) => Number(b.confirmed ?? false) - Number(a.confirmed ?? false) || b.probability - a.probability || a.postId - b.postId);
  const taken = new Map<string, number>();
  const hashes: [number, number][] = [];
  const out: ScopeExample[] = [];
  const tenth = (p: MatchingPost) => Math.floor(p.probability * 10) + (p.confirmed ? 100 : 0);
  while (out.length < most && open.length > 0) {
    let best = 0;
    for (let i = 1; i < open.length && tenth(open[i]!) === tenth(open[0]!); i++) {
      if ((taken.get(open[i]!.channel) ?? 0) < (taken.get(open[best]!.channel) ?? 0)) best = i;
    }
    const [post] = open.splice(best, 1);
    const hash = simhash(normalise(post!.text));
    if (hashes.some((h) => hamming(h, hash) <= NEARLY)) continue;
    hashes.push(hash);
    taken.set(post!.channel, (taken.get(post!.channel) ?? 0) + 1);
    const { text, confirmed = false, ...rest } = post!;
    out.push({ ...rest, second: confirmed, ...cut(text, words) });
  }
  return out;
}
