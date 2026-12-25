// What is new in the findings (#164): the groups that code puts every finding of two analyses into,
// which two findings are the same, and the words for both.

import { normalise } from './normalise.js';
import { countWords } from './words.js';
import type { Column, FindingView } from './questions.js';

export const NEWS_GROUPS = [
  'known',
  'new_post',
  'new_edited',
  'new_kept',
  'gone_window',
  'gone_not_kept',
  'gone_not_returned',
  'gone_edited',
  'differently',
  'cant_unread',
  'cant_post',
  'cant_comment',
] as const;
export type NewsGroup = (typeof NEWS_GROUPS)[number];

/** As the column of the table and the filter say it. */
export const NEWS_WORDS: Record<NewsGroup, string> = {
  known: 'known',
  new_post: 'new, from a new post',
  new_edited: 'new, from an edited post',
  new_kept: 'new, because its post is among the kept ones only now',
  gone_window: 'gone, because its post is outside the new window',
  gone_not_kept: 'gone, because its post isn’t kept any more',
  gone_not_returned: 'gone, because its post is no longer returned by Telegram',
  gone_edited: 'gone, because its post was edited and no longer says it',
  differently: 'the model read this post differently',
  cant_unread: 'can’t be known: the post wasn’t read on the other side',
  cant_post: 'can’t be compared: its post wasn’t comparable',
  cant_comment: 'can’t be compared: the comment wasn’t in the other set',
};

export const isNew = (g: NewsGroup): boolean => g.startsWith('new_');
export const isGone = (g: NewsGroup): boolean => g.startsWith('gone_');

export const DIFFERENTLY_SENTENCE =
  'A model reads a post otherwise each time, so a finding on one side only, of a text that didn’t change and was read twice, is no news: it is neither new nor gone.';
export const COMMENTS_SENTENCE = 'The two comment sets are mostly of other comments, so many findings of comments can’t be compared: a comment that is missing may only not have been chosen.';

// ---------------------------------------------------------------- the same finding

/** How many of the longer quote's words the two must share, where neither holds the other. */
export const SHARED_WORDS = 0.6;

export interface Matchable {
  number: number;
  /** The post, and where it is one the comment, as channel and number; null for a finding that names none. */
  place: string | null;
  /** Its values in the columns with a fixed list. Free text doesn't count. */
  fixed: string;
  quote: string;
  excluded: boolean;
}

const wordsOf = (quote: string): string[] => normalise(quote).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

interface Read {
  text: string;
  words: string[];
}

const read = (quote: string): Read => {
  const words = wordsOf(quote);
  return { words, text: words.length ? ` ${words.join(' ')} ` : ` ${normalise(quote).trim()} ` };
};

function shared(a: string[], b: string[]): number {
  const left = new Map<string, number>();
  for (const w of a) left.set(w, (left.get(w) ?? 0) + 1);
  let n = 0;
  for (const w of b) {
    const has = left.get(w) ?? 0;
    if (has > 0) {
      n++;
      left.set(w, has - 1);
    }
  }
  return n;
}

/** 0 where they aren't the same; the closer, the higher. */
function closeness(a: Read, b: Read): number {
  if (a.text === b.text) return 3;
  const [short, long] = a.text.length <= b.text.length ? [a, b] : [b, a];
  if (long.text.includes(short.text)) return 1 + short.text.length / long.text.length;
  const most = Math.max(a.words.length, b.words.length);
  const part = most ? shared(a.words, b.words) / most : 0;
  return part >= SHARED_WORDS ? part : 0;
}

/**
 * The pairs that are the same finding: of one post or comment, with the same fixed values, and quotes
 * that overlap. Excluded ones among themselves first, then the closest, each finding once.
 */
export function matchFindings<T extends Matchable>(before: T[], now: T[]): [T, T][] {
  const keyOf = (f: T) => `${f.place}\n${f.fixed}`;
  const earlier = new Map<string, { f: T; read?: Read }[]>();
  for (const f of before) {
    const key = keyOf(f);
    if (!earlier.has(key)) earlier.set(key, []);
    earlier.get(key)!.push({ f });
  }
  const candidates: { a: T; b: T; sameState: boolean; score: number }[] = [];
  for (const b of now) {
    const own = earlier.get(keyOf(b));
    if (!own) continue;
    let quote: Read | undefined;
    for (const was of own) {
      const a = was.f;
      // Word for word the same needs no reading, and most are.
      const score = a.quote === b.quote ? 3 : closeness((was.read ??= read(a.quote)), (quote ??= read(b.quote)));
      if (score > 0) candidates.push({ a, b, sameState: a.excluded === b.excluded, score });
    }
  }
  candidates.sort((x, y) => Number(y.sameState) - Number(x.sameState) || y.score - x.score || x.a.number - y.a.number || x.b.number - y.b.number);
  const taken = new Set<T>();
  return candidates.flatMap(({ a, b }): [T, T][] => {
    if (taken.has(a) || taken.has(b)) return [];
    taken.add(a);
    taken.add(b);
    return [[a, b]];
  });
}

// ---------------------------------------------------------------- what the page of an analysis is told

export interface NewsAnalysis {
  id: string;
  createdAt: string;
  /** The name of its collection. */
  collection: string;
}

export interface NewsCounts {
  group: NewsGroup;
  now: number;
  before: number;
  excludedNow: number;
  excludedBefore: number;
}

export interface NewsMark {
  group: NewsGroup;
  /** The number of the same finding in the earlier analysis. */
  same?: number;
  /** It was excluded there and a reader found it again. */
  excludedBefore?: true;
}

export interface NewsView {
  /** The earlier analyses of its line, the nearest first. */
  choices: NewsAnalysis[];
  since: NewsAnalysis;
  /** What differs so that nothing is compared. */
  differs: string[];
  /** What differs so that every post was read again, although the two can be compared. */
  readAgain: string[];
  counts: NewsCounts[];
  /** By the number of the finding of this analysis. */
  marks: Record<number, NewsMark>;
  /** The findings of the earlier analysis that this one has no counterpart of. */
  only: { finding: FindingView; group: NewsGroup }[];
  /** The earlier analysis' columns, and its origins where it has them. */
  columns: Column[];
  origins?: string[];
  comments: boolean;
}

export const excludedWords = (c: NewsCounts): string =>
  [c.excludedNow ? `${c.excludedNow} of the new analysis excluded` : '', c.excludedBefore ? `${c.excludedBefore} of the earlier one excluded` : ''].filter(Boolean).join(', ');

export const NOT_COMPARED = 'Nothing is compared: the two analyses didn’t ask the same.';
export const readAgainWords = (differs: string[]): string =>
  `Every post was read again, because ${differs.join(', ')} ${differs.length === 1 ? 'differs' : 'differ'}. Most of the differences below are likely the model’s own.`;

// ---------------------------------------------------------------- the written answer

/** Counted by code of the findings a statement names, of one of the two analyses. */
export interface Counted {
  findings: number;
  posts: number;
  channels: number;
}

export interface ChangeStatement {
  text: string;
  /** Numbers of findings of each analysis. A known finding stands on both sides. */
  now: number[];
  before: number[];
  counts: { now: Counted; before: Counted };
  /** How many numbers it named that it wasn't given. */
  takenOut: number;
}

export interface LeftOut {
  new: number;
  ofNew: number;
  gone: number;
  ofGone: number;
}

export interface ChangeAnswer {
  /** With their names and times, which it keeps when the older one is deleted. */
  since: NewsAnalysis;
  now: NewsAnalysis;
  writtenAt: string;
  model: string;
  costUsd: number;
  sections: { title: string; statements: ChangeStatement[] }[];
  /** The numbers of the groups, as they were when it was written. */
  counts: NewsCounts[];
  left?: LeftOut;
  /** The check of new findings against known ones got no usable answer, so some may repeat a known claim. */
  unchecked?: true;
}

export interface ChangeAnswerView extends ChangeAnswer {
  sinceDeleted: boolean;
  /** Findings of either analysis that were excluded after it was written. */
  excludedSince: number;
}

export const leftOutWords = (l: LeftOut): string =>
  `Left out, because the request has a size limit: ${l.new} of ${l.ofNew} new and ${l.gone} of ${l.ofGone} gone findings. The same share of each side is left out, those of the oldest posts first.`;

export const NO_POST_READ = 'One request writes it from the stored findings of both analyses. No post is read again. A check of new findings against known ones, a few small requests, is part of the price.';

// ---------------------------------------------------------------- the rules, in words

export const SAME_RULE = `Two findings are the same where they are of the same post (channel and number) or comment, have the same values in the columns with a fixed list, and their quotes overlap: one holds the other, or ${SHARED_WORDS * 100} % of the words of the longer one are in the other. Free text columns don’t count. Each finding is matched once, the closest first, excluded ones among themselves.`;

export const GROUP_RULES =
  'Code, not a model, put every finding of both analyses into one group. A post that is “no longer returned by Telegram” was in time and channels that both readings covered; the app can’t know why. A comment is matched by its post and its number under it, never by who wrote it.';

export const markWords = (m: NewsMark): string => (m.excludedBefore ? `${NEWS_WORDS[m.group]}; excluded before` : NEWS_WORDS[m.group]);

export const countLine = (c: NewsCounts): string => {
  const excluded = excludedWords(c);
  return `${NEWS_WORDS[c.group]}: ${c.now} now, ${c.before} before${excluded ? ` (${excluded})` : ''}`;
};

/** “before: 2 findings, 2 posts, 1 channel · now: …” */
export const countedWords = ({ before, now }: ChangeStatement['counts']): string => {
  const of = (c: Counted) => `${countWords(c.findings, 'finding')}, ${countWords(c.posts, 'post')}, ${countWords(c.channels, 'channel')}`;
  return `before: ${of(before)} · now: ${of(now)}`;
};

export const DIGEST_NOT_COMPARED = 'Digests aren’t compared, because they have no findings of their own. What changed in the posts is.';
