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

it('what the writer is told of origins has the number it had when it was last changed', () => {
  const finding = (number: number, postId: number) =>
    ({ number, postId, channelId: '1', channel: 'C', date: 1_760_000_000, quote: 'q', translation: 't', values: [], text: 'p', isForward: false });
  const told = toldOfOrigins(
    { told: TOLD },
    [finding(1, 1), finding(2, 2)],
    [{ text: 't', findings: [1] }, { text: 'u', findings: [2] }],
  );
  const group = told.ofGroup({ text: 't', findings: [1] });
  expect({ number: ORIGIN_RECONCILER_WORDING, checksum: sum([ORIGIN_RULES, ORIGIN_COMMENT_RULE, SAME_CHANNEL, told.whole, group]) }).toEqual({ number: 1, checksum: '7a28f3d7f8764b6bd1d9ada22d3701890a8198c71bfb89728694f985adc5ae0d' });
});
