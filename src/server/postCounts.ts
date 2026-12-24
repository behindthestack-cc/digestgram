import type { CommentCount, PostCounts, Reaction } from '../shared/postCounts.js';

/**
 * The numbers that a message of Telegram carries with it, so reading them costs no request. Only
 * the number of comments and the count of each reaction are taken: the message also names people
 * who reacted or commented (`recentReactions`, `recentRepliers`), and those are never read.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function countsOf(msg: any): PostCounts {
  return { comments: commentsOf(msg), reactions: reactionsOf(msg) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function commentsOf(msg: any): CommentCount {
  // In a group, `replies` counts the answers to a message and says nothing about comments.
  if (!msg.post) return 'unknown';
  return msg.replies?.comments ? Number(msg.replies.replies) : 'none';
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
