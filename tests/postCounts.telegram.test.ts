import { createRequire } from 'node:module';
import bigInt from 'big-integer';
import { describe, expect, it } from 'vitest';
import { countsOf } from '../src/server/postCounts.js';

/** What a post's numbers are, from a message as Telegram's own classes hold it (#84). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api } = createRequire(import.meta.url)('telegram') as any;

const post = (over: object = {}) =>
  new Api.Message({ id: 1, peerId: new Api.PeerChannel({ channelId: bigInt(5) }), date: 1, message: 'x', post: true, ...over });
const replies = (n: number, comments = true) => new Api.MessageReplies({ comments, replies: n, repliesPts: 1 });
const reactions = (...results: [object, number][]) =>
  new Api.MessageReactions({
    results: results.map(([reaction, count]) => new Api.ReactionCount({ reaction, count })),
  });

describe('the number of comments of a post', () => {
  it('is the number Telegram gives, 0 included', () => {
    expect(countsOf(post({ replies: replies(12) })).comments).toBe(12);
    expect(countsOf(post({ replies: replies(0) })).comments).toBe(0);
  });

  it('is none when the channel post has no comment section', () => {
    expect(countsOf(post()).comments).toBe('none');
    expect(countsOf(post({ replies: replies(3, false) })).comments).toBe('none');
  });

  it('is unknown when the message is no channel post, so Telegram says nothing about comments', () => {
    expect(countsOf(post({ post: false })).comments).toBe('unknown');
    expect(countsOf(post({ post: false, replies: replies(3, false) })).comments).toBe('unknown');
  });
});

describe('the reactions of a post', () => {
  it('are each reaction and its count, and nothing of who reacted', () => {
    const message = post({
      reactions: new Api.MessageReactions({
        results: [
          new Api.ReactionCount({ reaction: new Api.ReactionEmoji({ emoticon: '👍' }), count: 40 }),
          new Api.ReactionCount({ reaction: new Api.ReactionCustomEmoji({ documentId: bigInt('5368324170671202286') }), count: 3 }),
          new Api.ReactionCount({ reaction: new Api.ReactionPaid(), count: 7 }),
        ],
        recentReactions: [
          new Api.MessagePeerReaction({
            peerId: new Api.PeerUser({ userId: bigInt(987654321) }),
            date: 1,
            reaction: new Api.ReactionEmoji({ emoticon: '👍' }),
          }),
        ],
      }),
    });

    const counts = countsOf(message);

    expect(counts.reactions).toEqual([
      { kind: 'emoji', emoji: '👍', count: 40 },
      { kind: 'custom', id: '5368324170671202286', count: 3 },
      { kind: 'paid', count: 7 },
    ]);
    expect(JSON.stringify(counts)).not.toContain('987654321');
  });

  it('are an empty list when there are none', () => {
    expect(countsOf(post()).reactions).toEqual([]);
    expect(countsOf(post({ reactions: reactions([new Api.ReactionEmpty(), 1]) })).reactions).toEqual([]);
  });
});
