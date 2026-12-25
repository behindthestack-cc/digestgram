// What changed between two collections of a line (#163): the groups every post is in, the reasons why
// one isn't comparable, and the words for them. The earlier reading is always the first side.

import type { Id } from './types.js';
import { countWords } from './words.js';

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
