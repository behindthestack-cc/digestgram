// Which group a post is in where the reading's own times and ends decide it (#163), at the function
// that sorts the posts of two readings.
import { describe, expect, it } from 'vitest';
import { classify, type Reading } from '../src/server/changes/classify.js';
import type { ChannelReading } from '../src/server/changes/coverage.js';

const post = (msgId: number, date: number, text = `Post ${msgId}`) => ({ id: msgId, channel: '1', msgId, date, text });
const walk = (since: number, reading: ChannelReading) => ({ since, channels: new Map([['1', reading]]) });
const span = (oldest: number, newest: number) => ({ oldest, newest });

/** What is said of a post, number 7 of the time 700, that only the later reading has. */
function saidOf7(walks: Reading['walks'], had: number[]) {
  const found = classify({ walks, posts: had.map((n) => post(n, n * 100)) }, { walks: [walk(0, { readAt: 2000, reach: 'whole', span: span(7, 7) })], posts: [post(7, 700)] });
  return found.new.length ? 'new' : found.notComparable.later.get(7);
}

describe('a post that only the later reading has', () => {
  it('is new when it was published after the channel was read, also in the same second', () => {
    expect(saidOf7([walk(0, { readAt: 650, reach: 'whole', span: span(1, 6) })], [1, 6])).toBe('new');
    expect(saidOf7([walk(0, { readAt: 700.4, reach: 'cut', span: span(5, 6) })], [5, 6])).toBe('new');
  });

  it('is not new when Telegram held it back at the earlier reading, though its number is the highest', () => {
    expect(saidOf7([walk(0, { readAt: 900, reach: 'whole', span: span(1, 6) })], [1, 6])).toBe('not_returned');
  });

  it('is not new when it lies between the window of one part and the reading of another', () => {
    // The first walk read before it was published; the second, later one looked only from 1000 on.
    const walks = [walk(0, { readAt: 650, reach: 'whole', span: span(1, 6) }), walk(1000, { readAt: 1500, reach: 'whole', span: undefined })];
    expect(saidOf7(walks, [1, 6])).toBe('window');
  });

  it('is new after a reading that met only service messages, and unknown where that wasn’t recorded', () => {
    expect(saidOf7([walk(0, { readAt: 650, reach: 'cut', span: undefined })], [])).toBe('new');
    expect(saidOf7([walk(0, { readAt: 650, reach: null, span: undefined })], [])).toBe('unknown');
  });

  it('goes by its number where nobody recorded when the channel was read', () => {
    expect(saidOf7([walk(0, { readAt: 900, reach: null, span: span(1, 6) })], [1, 6])).toBe('new');
  });
});
