import { describe, expect, it } from 'vitest';
import { postEntry, sentLength, splitParts, type ReaderPost } from '../src/server/readers/split.js';

/** Plain code splits the posts into parts: every post once, in order, the same every time (#104). */

let seed = 0x5917;
const random = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
const int = (n: number) => Math.floor(random() * n);
const posts = (n: number): ReaderPost[] =>
  Array.from({ length: n }, (_, i) => ({
    postId: i + 1,
    channelTgId: `-100${int(3)}`,
    msgId: int(50),
    channel: 'Harbour notes',
    date: 1_760_000_000 + int(5) * 3600,
    text: ['', '🦀', 'می‌خواهم\nآب', 'x'.repeat(int(400))][int(4)]!,
  }));

describe('splitting', () => {
  it('puts every post into exactly one part, within both limits, the same every time', () => {
    for (let round = 0; round < 300; round++) {
      const given = posts([0, 1, int(8), int(60)][int(4)]!);
      const limits = { partChars: [1, 50, 120, 600, 40_000, 1e9][int(6)]!, partPosts: [1, 2, 7, 100][int(4)]! };
      const parts = splitParts(given, limits);
      expect(parts.flat().map((p) => p.postId).sort((a, b) => a - b)).toEqual(given.map((p) => p.postId));
      expect(splitParts([...given].reverse(), limits)).toEqual(parts);
      for (const part of parts) {
        expect(part.length).toBeGreaterThan(0);
        expect(part.length).toBeLessThanOrEqual(limits.partPosts);
        const length = part.reduce((n, p) => n + sentLength(p), 0);
        if (length > limits.partChars) expect(part).toHaveLength(1);
      }
      // Packed as full as the order allows: the next post would not have fitted.
      for (const [i, part] of parts.slice(0, -1).entries()) {
        const length = part.reduce((n, p) => n + sentLength(p), 0);
        const full = part.length === limits.partPosts || length + sentLength(parts[i + 1]![0]!) > limits.partChars;
        expect(full).toBe(true);
      }
    }
  });

  it('orders by channel and date', () => {
    const at = (channelTgId: string, date: number, msgId: number) => ({ postId: msgId, channelTgId, msgId, channel: 'c', date, text: 't' });
    const parts = splitParts([at('b', 1, 1), at('a', 9, 2), at('a', 3, 4), at('a', 3, 3)], { partChars: 1e6, partPosts: 100 });
    expect(parts[0]!.map((p) => p.msgId)).toEqual([3, 4, 2, 1]);
  });

  it('counts a post as it is sent, with its number, channel and date', () => {
    const post = { postId: 7, channelTgId: 'a', msgId: 1, channel: 'Tide notes', date: 0, text: 'two\nlines' };
    expect(sentLength(post)).toBe(JSON.stringify(postEntry(post, 100)).length + 1);
    expect(postEntry(post, 3)).toEqual({ post: 3, channel: 'Tide notes', date: '1970-01-01 00:00 UTC', text: 'two\nlines' });
  });
});
