// What changed between two collections of a line (#163): the groups every post is in, the reasons why
// one isn't comparable, and the words for them. The earlier reading is always the first side.

import type { Id } from './types.js';
import { countWords } from './words.js';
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
 * it. `unreadable`, `not_reached`: the later walk couldn't read it, or didn't get to it. The rest say
 * why it took another way.
 */
export type ChannelWhy =
  | 'came'
  | 'read_now'
  | 'unreadable'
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

/** One sentence a journalist understands. "Nothing changed" only where everything was comparable. */
export function headlineOf(posts: PostChanges, channels: ChannelChange[]): string {
  const parts = [
    ...(posts.new ? [countWords(posts.new, 'new post')] : []),
    ...(posts.edited ? [`${posts.edited.toLocaleString('en-US')} edited`] : []),
    ...(posts.gone ? [`${posts.gone.toLocaleString('en-US')} no longer returned by Telegram`] : []),
  ];
  if (parts.length) return parts.join(', ');
  const all = notComparableCount(posts) === 0 && channels.every((c) => c.state === 'both');
  return all ? 'Nothing changed' : 'Nothing changed in what could be compared';
}

export const REASON_TITLE: Record<Reason, string> = {
  channel_once: 'The channel was read only once',
  older: 'Older than what the other reading covers',
  limit: 'Under the limit of posts per channel',
  window: 'Outside the time the other reading covers',
  unknown: 'Nobody knows how far the other reading reached',
  not_returned: 'Telegram didn’t return it the earlier time',
};

export const REASON_WORDS: Record<Reason, string> = {
  channel_once: 'Its channel was new, gone or couldn’t be read one of the two times, so nobody can say whether the post is new or missing.',
  older: 'The other reading didn’t record how far it went, so it counts only from the oldest post it kept on.',
  limit: 'The other reading stopped at the limit of messages per channel before it got to this post.',
  window: 'The other reading only looked at a later time span.',
  unknown: 'The other reading kept no post of this channel and didn’t record how far it went.',
  not_returned:
    'The earlier reading covered its time and didn’t have it, though it has later posts of the channel. The app can’t know why: it may have come back, or Telegram didn’t return it then.',
};

export const GONE_WORDS = 'The app can’t know why: deleted, hidden or a fault.';

export const CHANNEL_WHY: Record<ChannelWhy, string> = {
  came: 'The walk came to it this time.',
  read_now: 'The earlier walk found it but didn’t read it.',
  unreadable: 'It couldn’t be read.',
  not_reached: 'The later reading didn’t get to it.',
  not_in_seeds: 'It isn’t one of the seeds any more.',
  over_limit: 'It was recommended, but the walk had reached its limit of channels.',
  led_gated_out: 'The channel that recommended it didn’t pass the expansion gate this time.',
  not_recommended: 'No channel that was read recommended it this time.',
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
  return group in GROUP_TITLE && (reason === null || group === 'nc-earlier' || group === 'nc-later');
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

const day = (iso: string) => iso.slice(0, 10);

/** What a selection made of a group holds, in sentences. */
export const fromChangesWords = (from: FromChanges): string =>
  `${groupTitle(from.group)}: ${countWords(from.posts, 'post')} of the comparison of “${from.earlier.name}” (read ${day(from.earlier.readAt)}) with “${from.later.name}” (read ${day(from.later.readAt)}).`;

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

export interface SelectionChanges {
  first: ComparedPick;
  second: ComparedPick;
  sameQuestion: boolean;
  /** What differs between what the two asked, where they didn't ask the same. */
  differs: FieldComparison[];
  keptFirst: number;
  keptSecond: number;
  /** Null unless both asked the same. */
  groups: Record<KeptGroup, number> | null;
  comments: [CommentsSide | null, CommentsSide | null];
}

export const OTHERWISE_WORDS = 'The text is the same, so this is no news: it was judged or filtered otherwise, or got no answer.';
export const COMMENTS_DIFFER = 'The two sets hold different comments: a comment that is missing may only not have been chosen. Comments aren’t compared one by one.';
