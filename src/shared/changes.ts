// What changed between two collections of a line (#163): the groups every post is in, the reasons why
// one isn't comparable, and the words for them. The earlier reading is always the first side.

import type { Id } from './types.js';
import type { SelectionSnapshot, Value } from '../server/snapshot.js';
import { hasNoCriteria } from './madeFrom.js';
import { countWords } from './words.js';
import { utcTime } from './snapshotWords.js';
import type { FieldComparison } from './snapshotCompare.js';

/** Why the app can't say whether a post changed. */
export const NOT_COMPARABLE = ['channel_once', 'older', 'limit', 'window', 'unknown', 'not_returned'] as const;
export type Reason = (typeof NOT_COMPARABLE)[number];

/** The side a post is of: it is only there. */
export type SideName = 'earlier' | 'later';

export interface ChangesSide {
  id: Id;
  /** The name the pages show it by. */
  name: string;
  readAt: string;
  incomplete: boolean;
  posts: number;
}

export interface NotComparable {
  side: SideName;
  reason: Reason;
  count: number;
}

export interface PostChanges {
  new: number;
  edited: number;
  gone: number;
  /** In both, with the same text. */
  same: number;
  notComparable: NotComparable[];
}

export type ChannelState = 'both' | 'new' | 'gone';

/**
 * Why a channel is new or gone: what is known. `read_now`: the earlier walk found it and didn't read
 * it. `unreadable`, `seed_not_found`, `not_reached`: the later walk couldn't read it, didn't find the
 * seed by its public name, or broke off before it got to it. The rest say why it took another way.
 */
export type ChannelWhy =
  | 'came'
  | 'read_now'
  | 'unreadable'
  | 'seed_not_found'
  | 'not_reached'
  | 'not_in_seeds'
  | 'over_limit'
  | 'led_gated_out'
  | 'not_recommended';

export interface ChannelChange {
  tgId: string;
  title: string;
  username: string | null;
  state: ChannelState;
  why?: ChannelWhy;
  /** The stored reason of a channel that couldn't be read. */
  detail?: string;
  /** Of a channel read both times that goes by another title or username. */
  renamed?: { title?: [string, string]; username?: [string | null, string | null] };
  posts: { earlier: number; later: number };
}

export interface Changes {
  projectId: Id;
  projectName: string;
  earlier: ChangesSide;
  later: ChangesSide;
  headline: string;
  posts: PostChanges;
  channels: ChannelChange[];
  seeds: { added: string[]; removed: string[] };
}

export const notComparableCount = (p: PostChanges, side?: SideName): number =>
  p.notComparable.reduce((n, c) => n + (!side || c.side === side ? c.count : 0), 0);

/**
 * One sentence a journalist understands. "Nothing changed" only where everything was comparable, and
 * nothing of the kind where not one post or channel was seen both times.
 */
export function headlineOf(posts: PostChanges, channels: ChannelChange[]): string {
  const parts = [
    ...(posts.new ? [countWords(posts.new, 'new post')] : []),
    ...(posts.edited ? [`${posts.edited.toLocaleString('en-US')} edited`] : []),
    ...(posts.gone ? [`${posts.gone.toLocaleString('en-US')} no longer returned by Telegram`] : []),
  ];
  if (parts.length) return parts.join(', ');
  const readTwice = channels.some((c) => c.state === 'both');
  const missed = notComparableCount(posts) > 0;
  if (!readTwice || (missed && posts.same === 0)) return 'Nothing could be compared';
  const all = !missed && channels.every((c) => c.state === 'both');
  return all ? 'Nothing changed' : 'Nothing changed in what could be compared';
}

export const REASON_TITLE: Record<Reason, string> = {
  channel_once: 'The channel was read only once',
  older: 'Older than what the other reading covers for sure',
  limit: 'Too far back for the other reading',
  window: 'Outside the time the other reading covers',
  unknown: 'Nobody knows how far the other reading reached',
  not_returned: 'Telegram didn’t return it the earlier time',
};

export const REASON_WORDS: Record<Reason, string> = {
  channel_once: 'Its channel was new, gone or couldn’t be read one of the two times, so nobody can say whether the post is new or missing.',
  older: 'The other reading didn’t record how far back it went, so only the time since the oldest post it kept is sure.',
  limit: 'A reading takes only so many of the newest messages of a channel. The other one ended before it got back to this post.',
  window: 'A reading looks at a span of time, such as the last 30 days. This post isn’t from the span of the other one.',
  unknown: 'The other reading kept no post of this channel and didn’t record how far back it went.',
  not_returned:
    'It was published before the earlier reading, which covered its time and didn’t get it. The app can’t know why: it may have been hidden then and have come back.',
};

export const GONE_WORDS = 'The app can’t know why: deleted, hidden or a fault.';

export const CHANNEL_WHY: Record<ChannelWhy, string> = {
  came: 'The walk came to it this time.',
  read_now: 'The earlier walk found it but didn’t read it.',
  unreadable: 'It couldn’t be read.',
  seed_not_found: 'It is a seed, but it couldn’t be found by its public name this time.',
  not_reached: 'The later reading ended before it got to it.',
  not_in_seeds: 'It isn’t one of the seeds any more.',
  over_limit: 'It was recommended, but the walk had reached its limit of channels.',
  led_gated_out: 'The walk didn’t go on from the channel that had recommended it.',
  not_recommended: 'None of the channels the walk went on from recommended it this time.',
};

// ---------------------------------------------------------------- groups that open as lists

/** The groups of posts of two collections. */
export const POST_GROUPS = ['new', 'edited', 'gone', 'same', 'nc-earlier', 'nc-later'] as const;
/** The groups of what one of two selections kept and the other didn't. */
export const KEPT_GROUPS = ['now-new', 'now-edited', 'now-uncomparable', 'now-otherwise', 'lost-gone', 'lost-edited', 'lost-uncomparable', 'lost-otherwise'] as const;
export type KeptGroup = (typeof KEPT_GROUPS)[number];

/** `nc-earlier-limit` is the part of `nc-earlier` with that reason. */
export function splitGroup(key: string): { group: string; reason: Reason | null } {
  const found = NOT_COMPARABLE.find((r) => key.endsWith(`-${r}`));
  return found ? { group: key.slice(0, -found.length - 1), reason: found } : { group: key, reason: null };
}

const GROUP_TITLE: Record<string, string> = {
  new: 'New posts',
  edited: 'Edited posts',
  gone: 'No longer returned by Telegram',
  same: 'Unchanged posts',
  'nc-earlier': 'Only in the earlier one, not comparable',
  'nc-later': 'Only in the later one, not comparable',
  'now-new': 'New posts that are now kept',
  'now-edited': 'Edited posts that are now kept',
  'now-uncomparable': 'Now kept, not comparable before',
  'now-otherwise': 'The same text, now kept',
  'lost-gone': 'Kept before, no longer returned by Telegram',
  'lost-edited': 'Edited posts that were kept before',
  'lost-uncomparable': 'Kept before, not comparable now',
  'lost-otherwise': 'The same text, no longer kept',
};

export const isGroup = (key: string): boolean => {
  const { group, reason } = splitGroup(key);
  return Object.hasOwn(GROUP_TITLE, group) && (reason === null || group === 'nc-earlier' || group === 'nc-later');
};

export function groupTitle(key: string): string {
  const { group, reason } = splitGroup(key);
  return reason ? `${GROUP_TITLE[group]}: ${REASON_TITLE[reason].toLowerCase()}` : (GROUP_TITLE[group] ?? key);
}

/** `startedFrom` of a selection made of a group. It holds the names and times, for when a collection is gone. */
export interface FromChanges {
  kind: 'changes';
  earlier: { id: Id; name: string; readAt: string };
  later: { id: Id; name: string; readAt: string };
  group: string;
  posts: number;
}

/** In which of the two a selection of this group lives: the one that holds its posts. */
export const sideOfGroup = (key: string): SideName => (key === 'gone' || key.startsWith('lost-') || key.startsWith('nc-earlier') ? 'earlier' : 'later');

/** With the time, because both may bear the same name. */
const readingWords = ({ name, readAt }: FromChanges['earlier']) => `“${name}” (read ${utcTime(Date.parse(readAt) / 1000)})`;

/** What a selection made of a group holds, in a sentence. */
export const fromChangesWords = (from: FromChanges): string =>
  `${groupTitle(from.group)}: ${countWords(from.posts, 'post')} of the comparison of ${readingWords(from.earlier)} with ${readingWords(from.later)}.`;

/** Which of the two collections were deleted since; null when both are there. */
export function deletedWords({ earlier, later }: { earlier: boolean; later: boolean }): string | null {
  if (earlier && later) return 'Both collections were deleted since.';
  return earlier || later ? `The ${earlier ? 'earlier' : 'later'} collection was deleted since.` : null;
}

export const FROM_CHANGES_HAS_NO_CRITERIA =
  'This selection is a group of a comparison of two collections, so it has no criteria or thresholds to change.';

// ---------------------------------------------------------------- selections

export interface ComparedPick {
  id: Id;
  name: string;
  createdAt: string;
  /** Of a later one: the selection of the earlier collection it is recorded as the refresh of. */
  refreshOf?: Id;
}

export interface SelectionChoices {
  earlier: ComparedPick[];
  later: ComparedPick[];
}

/** The pairs the page shows first: those recorded as refreshes of one another. */
export const recordedPairs = (c: SelectionChoices): [Id, Id][] => c.later.flatMap((s) => (s.refreshOf ? [[s.refreshOf, s.id] as [Id, Id]] : []));

/** What one comment set of a selection says about itself. */
export interface CommentsSide {
  setId: Id;
  createdAt: string;
  /** How its comments were chosen, in a sentence. */
  asked: string;
  fetched: number;
  /** The comments its posts have, as far as known; `existOpen` means at least that many. */
  exist: number;
  existOpen: boolean;
  /** How many sets the selection has; this is the newest. */
  sets: number;
  judged: number;
  counts: { support: number; oppose: number; mixed: number; unrelated: number; unsure: number; hostile: number; hostileOf: number };
}

/**
 * What two selections asked. `differently`: a value of the question that both recorded differs.
 * `unknown`: none does, and something wasn't recorded. `no_criteria` and `jev_off`: there is nothing
 * to compare, which is known. Only of `same` is anything said to be new among the kept posts.
 */
export type Asked = 'same' | 'differently' | 'unknown' | 'no_criteria' | 'jev_off';

/** The values of a snapshot that make the question Jev was asked about a post. */
export const QUESTION_FIELDS = ['criteria.topicStatement', 'criteria.coverage', 'criteria.filterRules', 'jev.enabled', 'jev.model', 'wording', 'jev.askKind', 'jev.maxCharsPerPost'] as const;

/** The value where it was recorded, as text to compare; undefined for a reconstructed or unknown one. */
export function recordedText(snapshot: SelectionSnapshot | null, key: (typeof QUESTION_FIELDS)[number]): string | undefined {
  const value = key.split('.').reduce<unknown>((node, name) => (node as Record<string, unknown> | undefined)?.[name], snapshot) as Value<unknown> | undefined;
  return value?.origin === 'recorded' ? JSON.stringify(value.recorded) : undefined;
}

export function askedOf(first: SelectionSnapshot | null, second: SelectionSnapshot | null): Asked {
  if (hasNoCriteria(first) || hasNoCriteria(second)) return 'no_criteria';
  if (recordedText(first, 'jev.enabled') === 'false' && recordedText(second, 'jev.enabled') === 'false') return 'jev_off';
  let all = true;
  for (const key of QUESTION_FIELDS) {
    const [a, b] = [recordedText(first, key), recordedText(second, key)];
    if (a === undefined || b === undefined) all = false;
    else if (a !== b) return 'differently';
  }
  return all ? 'same' : 'unknown';
}

/** Why nothing is grouped as new among the kept posts; `below` where the differences stand under it. */
export function askedWordsOf(asked: Exclude<Asked, 'same'>, below: boolean): { title: string; text: string } {
  const nothing = 'So the app says nothing about what is new among the kept posts.';
  switch (asked) {
    case 'differently':
      return { title: 'The two didn’t ask the same', text: below ? `${nothing} What differs is below.` : nothing };
    case 'unknown':
      return { title: 'It isn’t known whether the two asked the same', text: below ? `${nothing} What isn’t recorded is below.` : nothing };
    case 'no_criteria':
      return { title: 'There are no two questions to compare', text: `${nothing} A selection that was combined, chosen from findings or made of a comparison has no criteria of its own.` };
    case 'jev_off':
      return { title: 'There are no two questions to compare', text: `${nothing} Jev was off for both, so neither asked a question.` };
  }
}

export interface SelectionChanges {
  first: ComparedPick;
  second: ComparedPick;
  sameQuestion: boolean;
  /** The same in full. */
  asked: Asked;
  /** What differs between the two: what they asked, or, where that is the same, thresholds and filters. */
  differs: FieldComparison[];
  keptFirst: number;
  keptSecond: number;
  /** Null unless both asked the same. */
  groups: Record<KeptGroup, number> | null;
  comments: [CommentsSide | null, CommentsSide | null];
}

export const OTHERWISE_WORDS = 'The text is the same, so this is no news: it was judged or filtered otherwise, or got no answer.';
export const COMMENTS_DIFFER = 'The two sets hold different comments: a comment that is missing may only not have been chosen. Comments aren’t compared one by one.';
