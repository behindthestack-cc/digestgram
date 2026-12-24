import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import { COMMENT_FIXED, COMMENT_READER_WORDING } from '../src/server/questions/commentPrompt.js';
import { COMMENT_RECONCILER_WORDING, COMMENT_STAGES, IN_WORDS } from '../src/server/reconciler/commentPrompt.js';
import { entriesOf } from '../src/server/readers/entries.js';
import { postEntry } from '../src/server/readers/split.js';

/**
 * What comments add to what the models are asked has numbers of its own (#125), which the snapshot
 * records. The numbers of the texts without comments stay (readerWording and reconcilerWording).
 */

fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
vi.mock('../src/server/llm.js', async (original) => ({ ...(await original<object>()), chat: vi.fn() }));

const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const comment = (msgId: number, replyTo: number | null, text = `c${msgId}`) => ({
  msgId,
  date: 1_760_000_000,
  text,
  replyTo,
  sender: 'commenter' as const,
  commenter: 1,
  context: false,
});

it('what a reader is told of comments has the number it had when it was last changed', () => {
  const post = { postId: 1, channelTgId: '1', msgId: 1, channel: 'C', date: 1_760_000_000, text: 'p' };
  const entries = entriesOf([post], new Map([[1, [comment(1, null, ''), comment(2, 1), comment(3, 99), comment(4, 2)]]]), {
    partChars: 1000,
    entryComments: 2,
    entryCommentChars: 1000,
  });
  const checksum = sum([COMMENT_FIXED, entries.map((e, i) => postEntry(e, i + 1))]);
  expect({ number: COMMENT_READER_WORDING, checksum }).toEqual({ number: 1, checksum: '9e4d4e34b1f459b17a270b3ee6818ac01a94fe87b66e1cdfbfd7356c2c0afd43' });
});

it('what the reconciler is told of comments has the number it had when it was last changed', () => {
  const checksum = sum([COMMENT_STAGES, IN_WORDS]);
  expect({ number: COMMENT_RECONCILER_WORDING, checksum }).toEqual({ number: 1, checksum: '72b12bc88a9116ca04cf27f1e294a0fdd6051bb689933b55a67e4abbfd7ad50a' });
});
