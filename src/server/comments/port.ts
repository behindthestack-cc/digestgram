// The port of the comments: finding a channel and reading one block of a post's comments. It is its
// own and not part of the walk's, which can join channels. It has no call that changes anything.

import type { FetchedComment, Sender } from '../db/fetchedComment.js';

export type { FetchedComment, Sender };

export interface CommentBlock {
  /** How many comments the thread has. */
  count: number;
  /** Newest first. */
  comments: FetchedComment[];
  /** How many comments are as new as the offset or newer; 0 without an offset. */
  offsetRank: number;
  /** How many places of the thread the answer holds, comments or not. */
  length: number;
  /** The id of the oldest message of the answer, a comment or not; null for an empty answer. */
  lastId: number | null;
  /** Whether the thread has older ones than this answer. */
  older: boolean;
}

export interface ChannelHandle {
  /** The number Telegram gives the channel that holds the public name now. */
  readonly tgId: string;
}

export interface CommentsPort {
  findChannel(username: string): Promise<ChannelHandle>;
  readBlock(channel: ChannelHandle, postId: number, window: { offsetId: number; addOffset: number; limit: number }): Promise<CommentBlock>;
}

/**
 * Why Telegram didn't give it: no_thread (no comment section, closed or deleted), private,
 * channel_gone, not_found (no channel of that name), login (lost), flood (a wait over the limit),
 * connection, other.
 */
export type CommentsFailure = 'no_thread' | 'private' | 'channel_gone' | 'not_found' | 'login' | 'flood' | 'connection' | 'other';

/** Never holds the words of the library's error, which can name an account. */
export class CommentsError extends Error {
  constructor(readonly kind: CommentsFailure) {
    super(`Telegram: ${kind}`);
    this.name = 'CommentsError';
  }
}
