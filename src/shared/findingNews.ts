// What is new in the findings (#164): the groups that code puts every finding of two analyses into,
// which two findings are the same, and the words for both.

import { normalise } from './normalise.js';
import { countWords } from './words.js';
import type { Column, FindingView } from './questions.js';

export const NEWS_GROUPS = [
  'known',
  'known_edited',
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
  known_edited: 'known; its post was edited since',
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
  cant_comment: 'can’t be compared: the comment isn’t in the other set',
};

export const isNew = (g: NewsGroup): boolean => g.startsWith('new_');
export const isGone = (g: NewsGroup): boolean => g.startsWith('gone_');
export const isKnown = (g: NewsGroup): boolean => g.startsWith('known');

export const DIFFERENTLY_SENTENCE =
  'A model reads a post otherwise each time, so a finding on one side only, of words that stood in the post both times, is no news: it is neither new nor gone.';
export const KEPT_SENTENCE =
  'Where a post is among the kept ones only now, or isn’t kept any more, the words were in the post both times. The filter decided otherwise about it, so nobody said anything new or took anything back.';
export const EDITED_SENTENCE =
  'Where a finding is known although its post was edited, its words and numbers still stand there. The app can’t tell whether the edit turned round what they say, such as an added “not”. Compare the two versions.';
export const COMMENTS_SENTENCE =
  'The two comment sets needn’t hold the same comments, so findings of comments often can’t be compared: a comment that only one set has may not have been chosen for the other, or its post wasn’t in it.';

/** The numbers in one sentence, those apart that say nothing about what was written on Telegram. */
export function newsHeadline(counts: NewsCounts[]): string {
  const of = (...groups: NewsGroup[]) => counts.filter((c) => groups.includes(c.group)).reduce((n, c) => n + (isNew(c.group) ? c.now : c.before), 0);
  const parts = (
    [
      [of('new_post', 'new_edited'), (n) => countWords(n, 'new finding')],
      [of('new_kept'), (n) => `${countWords(n, 'finding')} of posts kept only now`],
      [of('gone_not_returned', 'gone_edited'), (n) => `${countWords(n, 'finding')} gone`],
      [of('gone_window'), (n) => `${countWords(n, 'finding')} of posts outside the new window`],
      [of('gone_not_kept'), (n) => `${countWords(n, 'finding')} of posts not kept any more`],
    ] satisfies [number, (n: number) => string][]
  ).flatMap(([n, words]) => (n > 0 ? [words(n)] : []));
  if (parts.length) return `${parts.join(', ')}.`;
  return counts.every((c) => isKnown(c.group)) ? 'Nothing is new or gone.' : 'Nothing is new or gone in what could be compared.';
}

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

export const wordsOf = (quote: string): string[] => normalise(quote).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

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
  const [least, most] = [Math.min(a.words.length, b.words.length), Math.max(a.words.length, b.words.length)];
  // They can't share more words than the shorter one has, so most needn't be counted.
  const part = most && least / most >= SHARED_WORDS ? shared(a.words, b.words) / most : 0;
  return part >= SHARED_WORDS ? part : 0;
}

/**
 * The pairs that are the same finding: of one post or comment, with the same fixed values, and quotes
 * that overlap, unless `apart` knows better. Excluded ones among themselves first, then the closest,
 * each finding once.
 */
export function matchFindings<T extends Matchable>(before: T[], now: T[], apart: (a: T, b: T) => boolean = () => false): [T, T][] {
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
      if (score > 0 && !apart(a, b)) candidates.push({ a, b, sameState: a.excluded === b.excluded, score });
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
  /** The day on which reading the posts of that collection from Telegram ended. */
  readOn?: string;
}

export interface NewsCounts {
  group: NewsGroup;
  now: number;
  before: number;
  excludedNow: number;
  excludedBefore: number;
}

/** What the app counts of one of the two analyses; a share is of the posts read. */
export interface SideNumbers {
  origin: 'before' | 'now';
  postsRead: number;
  channels: number;
  postsWithFindings: number;
  channelsWithFindings: number;
  findings: number;
  share: string;
  /** Only where it has findings of comments. */
  commentFindings?: number;
}

/** One of the lines the app writes of the two itself, without a model. */
export const numbersLine = (n: SideNumbers, withComments: boolean): string =>
  `${n.origin === 'before' ? 'Before' : 'Now'}: ${countWords(n.postsRead, 'post')} read, ${countWords(n.channels, 'channel')}, ${countWords(n.postsWithFindings, 'post')} with a finding (${n.share})${
    withComments ? `, ${countWords(n.commentFindings ?? 0, 'finding')} of comments` : ''
  }.`;
export const NUMBERS_NOTE = 'These count verified findings that aren’t excluded; the groups count all findings. A share can move by the model’s reading alone.';

export interface NewsMark {
  group: NewsGroup;
  /** The number of the same finding in the earlier analysis. */
  same?: number;
  /** It is of a comment. */
  comment?: true;
  /** It was excluded there and a reader found it again. */
  excludedBefore?: true;
}

export interface NewsView {
  /** The earlier analyses of its line, the nearest first. */
  choices: NewsAnalysis[];
  since: NewsAnalysis;
  /** Both analyses are of one collection, so its posts were read from Telegram once. */
  oneReading?: true;
  /** What the app counts of both itself, before first; absent where nothing is compared. */
  numbers?: SideNumbers[];
  /** Why nothing is compared, in a sentence; null where it is. */
  notCompared: string | null;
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

/** The text of a finding's post, or of its comment, in both collections. */
export interface TextVersions {
  before: string;
  now: string;
}

/** Of a finding whose post was edited, so that both versions of the text can be looked at. */
export const hasVersions = (g: NewsGroup): boolean => g === 'known_edited' || g === 'new_edited' || g === 'gone_edited';

export const excludedWords = (c: NewsCounts): string =>
  [c.excludedNow ? `${c.excludedNow} of the new analysis excluded` : '', c.excludedBefore ? `${c.excludedBefore} of the earlier one excluded` : ''].filter(Boolean).join(', ');

export const notAskedAlike = (differs: string[]): string => `Nothing is compared: the two analyses didn’t ask the same. What differs: ${differs.join(', ')}.`;
export const readAgainWords = (differs: string[]): string =>
  `Every post was read again, because this isn’t as it was then: ${differs.join(', ')}. So more findings than usual are only read differently.`;

// ---------------------------------------------------------------- the written answer

/** Counted by code of the findings a statement names, of one of the two analyses. */
export interface Counted {
  /** Of posts, and how many posts and channels they are of. */
  findings: number;
  posts: number;
  channels: number;
  /** Only where some are of comments: how many comments under how many posts. They are said by no channel. */
  comments?: { comments: number; underPosts: number };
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
  /** When its findings were taken: what was excluded later is still in it. */
  findingsAt: string;
  model: string;
  costUsd: number;
  subscriptionTokens?: number;
  sections: { title: string; statements: ChangeStatement[] }[];
  /** The numbers of the groups, as they were when it was written. */
  counts: NewsCounts[];
  left?: LeftOut;
  oneReading?: true;
  /** The check of new findings against known ones got no usable answer, so some may repeat a known claim. */
  unchecked?: true;
}

export interface ChangeAnswerView extends ChangeAnswer {
  sinceDeleted: boolean;
  /** Findings of either analysis that were excluded after it was written. */
  excludedSince: number;
}

/** What the runs that wrote, or tried to write, what changed did: none of them is a run of the analysis itself. */
export interface ChangeRuns {
  /** The latest one. */
  id: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  error: string | null;
  /** Of all of them together. */
  costUsd: number;
  subscriptionTokens?: number;
}

/** Where the answer rests on fewer findings than the table counts: the verified ones that aren't excluded. */
export interface NewsUsed {
  new: number;
  gone: number;
}
export const usedWords = (used: NewsUsed, counts: NewsCounts[]): string | null => {
  const all = { new: 0, gone: 0 };
  for (const c of counts) {
    if (isNew(c.group)) all.new += c.now;
    if (isGone(c.group)) all.gone += c.before;
  }
  return all.new === used.new && all.gone === used.gone
    ? null
    : `It is written from ${used.new} of the ${all.new} new and ${used.gone} of the ${all.gone} gone findings: only from verified ones that aren’t excluded. The table counts all.`;
};

const NOT_WRITTEN = 'What changed couldn’t be written';
export const notWritten = (why: string | null): string => (why?.startsWith(NOT_WRITTEN) ? why : `${NOT_WRITTEN}${why ? `: ${why}` : '.'}`);

/** The days a written answer may speak of, which would otherwise stand nowhere. */
export const readDaysWords = ({ since, now, oneReading }: Pick<ChangeAnswer, 'since' | 'now' | 'oneReading'>): string =>
  !since.readOn || !now.readOn
    ? ''
    : oneReading
      ? `Their posts were read from Telegram once; that ended on ${now.readOn}.`
      : since.readOn === now.readOn
        ? `Reading their posts from Telegram ended on ${now.readOn} for both, each in a reading of its own.`
        : `Reading their posts from Telegram ended on ${since.readOn} and ${now.readOn}.`;

export const NO_FINDING_NAMED = 'It names no finding. Don’t rely on it.';
export const takenOutWords = (n: number): string => `${countWords(n, 'number that it wasn’t given was', 'numbers that it wasn’t given were')} taken out.`;
export const UNCHECKED = 'The check of new findings against known ones got no usable answer, so a new finding may repeat a claim that was made before.';
export const excludedSinceWords = (n: number): string =>
  `${countWords(n, 'finding was', 'findings were')} excluded after this was written, so it may still rest on ${n === 1 ? 'it' : 'them'}.`;

export const leftOutWords = (l: LeftOut): string =>
  `Left out, because the request has a size limit: ${l.new} of ${l.ofNew} new and ${l.gone} of ${l.ofGone} gone findings. The same share of both is left out, those of the oldest posts first.`;

export const NO_POST_READ = 'One request writes it from the stored findings of both analyses. No post is read again. A check of new findings against known ones, a few small requests, is part of the price.';

// ---------------------------------------------------------------- the rules, in words

export const SAME_RULE = `Two findings are the same where they are of the same post (channel and number) or comment, have the same values in the columns with a fixed list, and their quotes overlap: one holds the other, or ${SHARED_WORDS * 100} % of the words of the longer one are in the other. Free text columns don’t count. In an edited post they aren’t the same where a number in one quote stands nowhere in the other version. Each finding is matched once, the closest first, excluded ones among themselves.`;

export const GROUP_RULES =
  'Code, not a model, put every finding of both analyses into one group. A post is new only where it was published after the earlier reading of its channel. In an edited post a finding is new or gone only where a number in its quote, or the larger part of the quote by whole sentences, stands in one version and not in the other. A post that is “no longer returned by Telegram” was in time and channels that both readings covered; the app can’t know why. A comment is matched by its post and its number under it, never by who wrote it.';

/** Of one finding: the edited text may be that of a comment. */
export const wordsFor = (group: NewsGroup, ofComment: boolean): string => (ofComment ? NEWS_WORDS[group].replace('its post was edited', 'the comment was edited').replace('an edited post', 'an edited comment') : NEWS_WORDS[group]);
export const markWords = (m: NewsMark): string => `${wordsFor(m.group, m.comment === true)}${m.excludedBefore ? '; excluded before' : ''}`;

export const countLine = (c: NewsCounts): string => {
  const excluded = excludedWords(c);
  return `${NEWS_WORDS[c.group]}: ${c.now} now, ${c.before} before${excluded ? ` (${excluded})` : ''}`;
};

/** “before: 2 findings, 2 posts, 1 channel · now: …” */
export const countedWords = ({ before, now }: ChangeStatement['counts']): string => {
  const of = ({ findings, posts, channels, comments }: Counted) =>
    findings === 0 && !comments
      ? 'none'
      : [
          ...(findings > 0 ? [`${countWords(findings, 'finding')}, ${countWords(posts, 'post')}, ${countWords(channels, 'channel')}`] : []),
          ...(comments ? [`${countWords(comments.comments, 'comment')} under ${countWords(comments.underPosts, 'post')}`] : []),
        ].join(' and ');
  return `before: ${of(before)} · now: ${of(now)}`;
};

export const DIGEST_NOT_COMPARED = 'Digests aren’t compared, because they have no findings of their own. What changed in the posts is.';
