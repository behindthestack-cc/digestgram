import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import { ORIGIN_FIXED, ORIGIN_READER_WORDING } from '../src/server/questions/originPrompt.js';
import { ORIGIN_RECONCILER_WORDING, ORIGIN_RULES, SAME_CHANNEL, toldOfOrigins } from '../src/server/reconciler/origins.js';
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
  expect({ number: ORIGIN_READER_WORDING, checksum: sum([ORIGIN_FIXED, postEntry(post, 1)]) }).toEqual({ number: 1, checksum: 'fb39028fa1aeabc033bb129ec9dce1d3ec41dab72b11b4fdcf162ace70840f33' });
});

it('what the writer is told of origins has the number it had when it was last changed', () => {
  const finding = (number: number, postId: number) =>
    ({ number, postId, channelId: '1', channel: 'C', date: 1_760_000_000, quote: 'q', translation: 't', values: [], text: 'p', isForward: false });
  const told = toldOfOrigins(
    { told: { names: ['A', 'B'], placesOf: (id) => (id === 1 ? [0, 1] : [0]), read: [{ posts: 40, channels: 2 }, { posts: 3, channels: 1 }] } },
    [finding(1, 1), finding(2, 2)],
    [{ text: 't', findings: [1] }, { text: 'u', findings: [2] }],
  );
  const group = told.ofGroup({ text: 't', findings: [1] });
  expect({ number: ORIGIN_RECONCILER_WORDING, checksum: sum([ORIGIN_RULES, SAME_CHANNEL, told.whole, group]) }).toEqual({ number: 1, checksum: '63192edb3313217ef8023e77475dd5ceb12ca9c2cca94dc30c5eb48c06814425' });
});
