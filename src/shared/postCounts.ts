/**
 * The numbers of a post: its comments and reactions, as Telegram reported them when the post was
 * read. They are not live. Only numbers: nothing about who commented or reacted.
 */

/**
 * How many comments a post has. `none`: its channel has no comments, which is not the same as 0.
 * `unknown`: it was read before they were stored, or Telegram gave no number and didn't say that the
 * channel has no comments. The two can be told apart: in the first case the reactions are unknown too.
 */
export type CommentCount = number | 'none' | 'unknown';

/** One reaction and how often it was given. A custom emoji has an id and no character; a paid one has neither. */
export type Reaction =
  | { kind: 'emoji'; emoji: string; count: number }
  | { kind: 'custom'; id: string; count: number }
  | { kind: 'paid'; count: number };

/** A post's reactions, empty when there are none; `unknown` for a post read before they were stored. */
export type Reactions = Reaction[] | 'unknown';

export interface PostCounts {
  comments: CommentCount;
  reactions: Reactions;
}
