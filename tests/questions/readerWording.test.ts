import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { DEFAULT_INSTRUCTIONS, READER_TEMPERATURE, READER_WORDING } from '../../src/server/questions/prompt.js';
import { PART_POSTS } from '../../src/server/readers/limits.js';
import { requestsFor } from '../../src/server/questions/task.js';
import type { ReaderPost } from '../../src/server/readers/split.js';
import { recorded, type QuestionSnapshot } from '../../src/server/snapshot.js';

/**
 * What a reader is asked has a number (#104), as what a digest's models are asked has. The snapshot
 * of a question records it, because the texts and numbers in the code aren't in the snapshot, and an
 * analysis's missing parts are asked for later with them. This test notices when they change and the
 * number doesn't.
 */

const posts: ReaderPost[] = Array.from({ length: 130 }, (_, i) => ({
  postId: i + 1,
  channelTgId: String(1 + (i % 3)),
  msgId: i,
  channel: `C${i % 3}`,
  date: 1_700_000_000 + i * 977,
  text: `${i} ${'long words '.repeat(i === 7 ? 4000 : i % 11)}`,
}));

const snapshot: QuestionSnapshot = {
  version: 3,
  kind: 'question',
  question: recorded('Q'),
  instructions: recorded(DEFAULT_INSTRUCTIONS),
  columns: recorded([
    { name: 'A', description: 'a', type: 'text', values: [] },
    { name: 'B', description: 'b', type: 'list', values: ['x', 'unclear'] },
  ]),
  language: recorded('English'),
  reasoningEffort: recorded('low'),
  temperature: recorded(READER_TEMPERATURE),
  models: { reader: recorded('m'), reconciler: recorded('r') },
  limits: { partChars: recorded(40_000), partPosts: recorded(PART_POSTS) },
  wording: recorded(READER_WORDING),
  reconciler: {
    instructions: recorded('i'),
    ownModel: recorded(false),
    temperature: recorded(0.2),
    reasoningEffort: recorded('low'),
    inputChars: recorded(60_000),
    maxTokens: recorded(16_000),
    nearDistance: recorded(14),
    wording: recorded(1),
  },
};

it('what a reader is asked has the number it had when it was last changed', () => {
  const checksum = createHash('sha256').update(JSON.stringify(requestsFor(snapshot, posts))).digest('hex');
  expect(
    { number: READER_WORDING, checksum },
    'What a reader is asked has changed. Raise READER_WORDING in src/server/questions/prompt.ts, then put the new number and the checksum from this failure into this test.',
  ).toEqual({ number: 3, checksum: '1e943c221210d0ceea2e77e97751d55901dd7c6c0bd5aab1aa3e946762950f71' });
});
