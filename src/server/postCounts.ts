import type { CommentCount, PostCounts, Reaction } from '../shared/postCounts.js';

/**
 * The numbers that a message of Telegram carries with it, so reading them costs no request. Only
 * the number of comments and the count of each reaction are taken: the message also names people
 * who reacted or commented (`recentReactions`, `topReactors`, `recentRepliers`), and those are
 * never read. `channel` is the channel of the message as Telegram describes it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function countsOf(msg: any, channel: any): PostCounts {
  return { comments: commentsOf(msg, channel), reactions: reactionsOf(msg) };
}

/**
 * A post without a number doesn't say why: its comments may be closed, or Telegram may keep the
 * number from an account outside the channel (nobody has measured that, see #69). Only the channel
 * can settle it: without a discussion group (`hasLink`) none of its posts has comments. A `min`
 * channel comes with fields left out, so there a missing group means nothing.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function commentsOf(msg: any, channel: any): CommentCount {
  // In a group, `replies` counts the answers to a message and says nothing about comments.
  if (!msg.post) return 'unknown';
  if (msg.replies?.comments) return Number(msg.replies.replies);
  return channel.hasLink || channel.min ? 'unknown' : 'none';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function reactionsOf(msg: any): Reaction[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (msg.reactions?.results ?? []).flatMap(({ reaction, count }: any): Reaction[] => {
    switch (reaction.className) {
      case 'ReactionEmoji':
        return [{ kind: 'emoji', emoji: reaction.emoticon, count }];
      case 'ReactionCustomEmoji':
        return [{ kind: 'custom', id: String(reaction.documentId), count }];
      case 'ReactionPaid':
        return [{ kind: 'paid', count }];
      default: // ReactionEmpty stands for no reaction
        return [];
    }
  });
}
