import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import { ORIGIN_COMMENTS_FIXED, ORIGIN_FIXED, ORIGIN_READER_WORDING } from '../src/server/questions/originPrompt.js';
import { ORIGIN_COMMENT_RULE, ORIGIN_RECONCILER_WORDING, ORIGIN_RULES, SAME_CHANNEL, toldOfOrigins } from '../src/server/reconciler/origins.js';
import { postEntry } from '../src/server/readers/split.js';

/**
 * What origins add to what the models are asked has numbers of its own (#162), which the snapshot
 * records. The numbers of the texts without them stay.
 */

fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
vi.mock('../src/server/llm.js', async (original) => ({ ...(await original<object>()), chat: vi.fn() }));

const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

it('what a reader is told of origins has the number it had when it was last changed', () => {
  const post = { postId: 1, channelTgId: '1', msgId: 1, channel: 'C', date: 1_760_000_000, text: 'p', origin: ['A', 'B'] };
  expect({ number: ORIGIN_READER_WORDING, checksum: sum([ORIGIN_FIXED, ORIGIN_COMMENTS_FIXED, postEntry(post, 1)]) }).toEqual({ number: 1, checksum: 'b5764329967f84558a23f8edd7f61ea287bc9f581f1347a728abdc2c0b39582f' });
});

const TOLD = { names: ['A', 'B'], placesOf: (id: number) => (id === 1 ? [0, 1] : [0]), read: [{ posts: 40, channels: 2 }, { posts: 3, channels: 1 }] };

it('a comment with two findings is one comment of its origin, as in its group', () => {
  const finding = (number: number) =>
    ({ number, postId: 1, channelId: '1', channel: 'C', date: 1_760_000_000, quote: `q${number}`, translation: 't', values: [], text: 'p', isForward: false, comment: { msgId: 7, by: 'commenter' as const, commenter: 1, voice: 1 } });
  const { whole, ofGroup, rules } = toldOfOrigins({ told: TOLD }, [finding(1), finding(2)], [{ text: 't', findings: [1, 2] }]);
  expect(whole![0]).toMatchObject({ comments: 1, underPosts: 1, findings: 0 });
  expect(ofGroup({ text: 't', findings: [1, 2] }).byOrigin![0]).toEqual({ origin: 'A', comments: 1, underPosts: 1 });
  expect(rules.join()).toContain('never of a commenter');
});

it('a group has a share of each origin of which enough was read, so that a large one isn’t louder for its size', () => {
  const finding = (number: number, postId: number) =>
    ({ number, postId, channelId: '1', channel: 'C', date: 1_760_000_000, quote: 'q', translation: 't', values: [], text: 'p', isForward: false });
  const { ofGroup, rules } = toldOfOrigins({ told: TOLD }, [finding(1, 1), finding(2, 2)], [{ text: 't', findings: [1, 2] }]);
  expect(ofGroup({ text: 't', findings: [1, 2] }).byOrigin).toEqual([
    { origin: 'A', findings: 2, posts: 2, channels: 1, share: '5 %' },
    { origin: 'B', findings: 1, posts: 1, channels: 1 },
  ]);
  expect(rules.join()).not.toContain('commenter');
});

/** A group of one finding per post; the posts have the places given for them. Of comments where `comments` is set. */
function said(names: string[], places: number[][], comments = false) {
  const of = places.map((_, i) => ({
    number: i + 1, postId: i + 1, channelId: '1', channel: 'C', date: 1_760_000_000, quote: 'q', translation: 't', values: [], text: 'p', isForward: false,
    ...(comments ? { comment: { msgId: 7, by: 'commenter' as const, commenter: 1, voice: 1 } } : {}),
  }));
  const material = { told: { names, placesOf: (id: number) => places[id - 1]!, read: names.map(() => ({ posts: 3, channels: 1 })) } };
  const group = { text: 't', findings: of.map((f) => f.number) };
  const { byOrigin: _, ...rest } = toldOfOrigins(material, of, [group]).ofGroup(group);
  return rest;
}

it('says outright of every group which labels its posts are under, so that nobody reads “both” from a missing count', () => {
  expect(said(['A', 'B'], [[0], [0]])).toEqual({ postsOf: { only: 'A' } });
  expect(said(['A', 'B'], [[1]])).toEqual({ postsOf: { only: 'B' } });
  expect(said(['A', 'B'], [[0, 1]])).toEqual({ postsOf: { all: true } });
  expect(said(['A', 'B'], [[0], [1]])).toEqual({ postsOf: { all: true } });
  expect(said(['A', 'B', 'C'], [[2], [0]])).toEqual({ postsOf: { some: ['A', 'C'] } });
  expect(said(['A', 'B', 'C'], [[0, 1], [2]])).toEqual({ postsOf: { all: true } });
  expect(said(['A', 'B'], [[], []])).toEqual({ postsOf: { none: true } });
  expect(said(['A', 'B'], [[1], []])).toEqual({ postsOf: { only: 'B' }, alsoWithoutLabel: true });
});

it('says it of comments as of the posts they stand under, never of a commenter', () => {
  expect(said(['A', 'B'], [[0]], true)).toEqual({ underPostsOf: { only: 'A' } });
  expect(said(['A', 'B'], [[0, 1], []], true)).toEqual({ underPostsOf: { all: true }, alsoWithoutLabel: true });
});

it('what the writer is told of origins has the number it had when it was last changed', () => {
  const finding = (number: number, postId: number) =>
    ({ number, postId, channelId: '1', channel: 'C', date: 1_760_000_000, quote: 'q', translation: 't', values: [], text: 'p', isForward: false });
  const told = toldOfOrigins(
    { told: TOLD },
    [finding(1, 1), finding(2, 2)],
    [{ text: 't', findings: [1] }, { text: 'u', findings: [2] }],
  );
  const group = told.ofGroup({ text: 't', findings: [1] });
  expect({ number: ORIGIN_RECONCILER_WORDING, checksum: sum([ORIGIN_RULES, ORIGIN_COMMENT_RULE, SAME_CHANNEL, told.whole, group]) }).toEqual({ number: 2, checksum: 'a8ed29a45e1136555ff134f90623e95d6eb15a720ed4ff89a1d02ab9cb0e0bc1' });
});
