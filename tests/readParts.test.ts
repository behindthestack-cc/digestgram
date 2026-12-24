import { beforeEach, expect, it, vi } from 'vitest';

/** Reading in parts apart from any question (#104): what the digest and the trial use as well. */

vi.mock('../src/server/llm.js', async (actual) => ({ ...(await actual<typeof import('../src/server/llm.js')>()), chat: vi.fn() }));

import { chat } from '../src/server/llm.js';
import { readParts, type ReadHooks, type ReaderTask } from '../src/server/readers/read.js';
import type { ReaderPost } from '../src/server/readers/split.js';

const task: ReaderTask<string> = {
  model: 'm',
  temperature: 0,
  reasoningEffort: null,
  system: 's',
  user: (part) => part.map((p) => p.text).join(' '),
  maxTokens: () => 100,
  check: () => ({ ok: true, rows: ['row'] }),
};
const parts = Array.from({ length: 20 }, (_, i): ReaderPost[] => [{ postId: i, channelTgId: 'c', msgId: i, channel: 'C', date: 0, text: `t${i}` }]);
const hooks = (over: Partial<ReadHooks<string>> = {}): ReadHooks<string> => ({ cancelled: () => false, charge: () => {}, sentAgain: () => {}, done: () => {}, ...over });

beforeEach(() => {
  vi.mocked(chat).mockReset().mockImplementation(async () => ({ text: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } }));
});

it('asks for no further part, which would be paid for, once a part couldn’t be stored', async () => {
  const done = vi.fn().mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  await expect(readParts(parts, task, 3, hooks({ done }))).rejects.toThrow('database is locked');
  await new Promise((r) => setTimeout(r, 20));
  expect(chat).toHaveBeenCalledTimes(3);
});

it('never has more requests on their way than it may', async () => {
  let going = 0;
  let most = 0;
  vi.mocked(chat).mockImplementation(async () => {
    most = Math.max(most, ++going);
    await new Promise((r) => setTimeout(r, 1));
    going--;
    return { text: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } };
  });
  const numbers: number[] = [];
  expect(await readParts(parts, task, 4, hooks({ done: ({ number }) => void numbers.push(number) }))).toEqual({ stopped: null });
  expect(most).toBe(4);
  expect(numbers.sort((a, b) => a - b)).toEqual(parts.map((_, i) => i + 1));
});
