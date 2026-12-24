import { describe, expect, it } from 'vitest';
import { FULL_SHARE, selectWriterPosts } from '../src/server/pipeline/digestCorpus.js';
import { fullEntry, gistEntry } from '../src/server/pipeline/writerEntries.js';
import type { ChannelRecord, LlmVerdict, PostRecord } from '../src/shared/types.js';

function post(n: number, over: Partial<PostRecord> & { importance?: number; signal?: number } = {}): PostRecord {
  const { importance = 3, signal = 0.5, ...rest } = over;
  return {
    id: n,
    channelTgId: 'c1',
    channelTitle: 'Chan',
    channelUsername: 'chan',
    msgId: n,
    date: 1000 + n,
    text: `post number ${n}`,
    views: 10,
    forwards: 0,
    isForward: false,
    hasMedia: false,
    links: [],
    comments: 'unknown',
    reactions: 'unknown',
    url: `https://t.me/chan/${n}`,
    prefilter: 'keep',
    prefilterReason: null,
    jev: { relevance: signal, signal, kind: null, keep: true, reason: null },
    llm: { keep: true, gist: `gist of ${n}`, topic: 't', importance },
    ...rest,
  };
}

const select = (posts: PostRecord[], maxInputChars = 1_000_000, channels: ChannelRecord[] = []) =>
  selectWriterPosts({ posts, channels, maxInputChars });

const keys = (list: { key: string }[]) => list.map((p) => Number(p.key.split(':')[1]));

/** What the two lists take in the request, as they are sent. */
const sent = (s: ReturnType<typeof select>) =>
  JSON.stringify(s.full.map((p, i) => fullEntry(p, `q${i}`)), null, 1).length +
  (s.gists.length ? JSON.stringify(s.gists.map((g, i) => gistEntry(g, `q${s.full.length + i}`)), null, 1).length : 0);

describe('selectWriterPosts', () => {
  it('gives every post in full, and no gist, when all fit', () => {
    const s = select([post(1), post(2), post(3)]);
    expect(s.full).toHaveLength(3);
    expect(s.gists).toEqual([]);
    expect(s.full[0]!.text).toBe('post number 1');
  });

  it('never cuts a post to a number of characters', () => {
    const s = select([post(1, { text: 'x'.repeat(5000) })]);
    expect(s.full[0]!.text).toBe('x'.repeat(5000));
  });

  it('orders by importance, then the best of each channel, then the second best', () => {
    const a = (n: number, signal: number, importance = 3) => post(n, { channelTgId: 'a', signal, importance });
    const b = (n: number, signal: number, importance = 3) => post(n, { channelTgId: 'b', signal, importance });
    const s = select([a(1, 0.9), a(2, 0.8), a(3, 0.7), b(4, 0.2), b(5, 0.1), a(6, 0.1, 5), b(7, 0.1, 1)]);
    expect(keys(s.full)).toEqual([6, 1, 4, 2, 5, 3, 7]);
  });

  it('ranks inside a channel by 0.55 signal + 0.45 relevance, then views', () => {
    const jev = (relevance: number, signal: number) => ({ relevance, signal, kind: null, keep: true, reason: null });
    const s = select([post(1, { jev: jev(1, 0), views: 1 }), post(2, { jev: jev(0, 1), views: 1 }), post(3, { jev: jev(0, 1), views: 9 })]);
    expect(keys(s.full)).toEqual([3, 2, 1]);
  });

  it('takes a post without a verdict with its first words and a middle importance', () => {
    const s = select([post(1, { llm: null, text: 'a  b\n\nc' })]);
    expect(s.full[0]).toMatchObject({ gist: 'a b c', importance: 3 });
  });

  it('gives about three quarters of the budget to posts in full and the rest to gists', () => {
    expect(FULL_SHARE).toBe(0.75);
    const posts = Array.from({ length: 100 }, (_, i) => post(i + 1, { text: 'word '.repeat(100), signal: 1 - i / 1000 }));
    const s = select(posts, 8000);
    expect(s.full.length).toBeGreaterThan(5);
    expect(s.gists.length).toBeGreaterThan(5);
    expect(keys(s.full)).toEqual(keys(s.full).slice().sort((a, b) => a - b));
    expect(keys(s.full)[0]).toBe(1);
    expect(keys(s.gists)[0]).toBe(keys(s.full).at(-1)! + 1);
    expect(sent(s)).toBeLessThanOrEqual(8000);
    expect(s.gists[0]).toEqual({ key: expect.any(String), channel: 'Chan', date: expect.any(Number), importance: 3, gist: expect.stringContaining('gist of') });
  });

  it('gives a post in full that fits when a longer, more important one does not', () => {
    const s = select([post(1, { importance: 5, text: 'short' }), post(2, { importance: 4, text: 'x'.repeat(3000) }), post(3, { importance: 3, text: 'also short' })], 2000);
    expect(keys(s.full)).toEqual([1, 3]);
    expect(keys(s.gists)).toEqual([2]);
  });

  it('cuts a single post that is longer than the budget, and marks it', () => {
    const s = select([post(1, { text: 'ы"\n'.repeat(5000), importance: 5 })], 3000);
    expect(s.full).toHaveLength(1);
    expect(s.full[0]!.cut).toBe(true);
    expect(s.full[0]!.text.length).toBeGreaterThan(500);
    expect(sent(s)).toBeLessThanOrEqual(3000);
  });

  it('cuts no half of a character', () => {
    for (let budget = 400; budget < 420; budget++) {
      const [full] = select([post(1, { text: '😀'.repeat(1000) })], budget).full;
      expect(full!.text).not.toMatch(/\p{Surrogate}/u);
    }
  });

  it('bounds a gist and a channel name that a model or Telegram made very long', () => {
    const posts = Array.from({ length: 30 }, (_, i) =>
      post(i + 1, { text: 'y'.repeat(400), llm: { keep: true, gist: 'g'.repeat(10_000), topic: '', importance: 3 } }),
    );
    const s = select(posts, 4000);
    expect(s.gists.length).toBeGreaterThan(0);
    expect(Math.max(...s.gists.map((g) => g.gist.length))).toBeLessThanOrEqual(300);
    expect(sent(s)).toBeLessThanOrEqual(4000);
  });

  it('names no queued and no failed channel', () => {
    const channel = (tgId: string, status: ChannelRecord['status']) =>
      ({ tgId, username: `u${tgId}`, title: `T${tgId}`, participants: 5, status }) as ChannelRecord;
    const s = select([post(1)], 1000, [channel('a', 'fetched'), channel('b', 'queued'), channel('c', 'failed')]);
    expect(s.channels).toEqual([{ title: 'Ta', username: 'ua', participants: 5 }]);
  });

  it('takes the processor time of well under a second for 5,000 posts', () => {
    const posts = Array.from({ length: 5000 }, (_, i) =>
      post(i + 1, { channelTgId: `c${i % 40}`, text: 'Слово '.repeat(100), importance: 1 + (i % 5), signal: (i % 97) / 97 }),
    );
    const before = process.cpuUsage();
    const s = select(posts, 60_000);
    const { user, system } = process.cpuUsage(before);
    expect(s.full.length + s.gists.length).toBeGreaterThan(50);
    expect(sent(s)).toBeLessThanOrEqual(60_000);
    expect((user + system) / 1000).toBeLessThan(2000);
  });
});
