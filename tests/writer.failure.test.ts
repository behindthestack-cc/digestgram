import { describe, expect, it, vi } from 'vitest';
import { fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';

/** A writer call that fails after its repair round was still paid for: the failure carries the usage of both calls. */

const chatMock = vi.fn();
vi.mock('../src/server/llm.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/server/llm.js')>()), chat: chatMock }));

const { writeDigest } = await import('../src/server/pipeline/writer.js');
const { UnusableAnswer } = await import('../src/server/structuredChat.js');
const { loadConfig } = await import('../src/server/config.js');
loadConfig();

const input = {
  projectName: 'Bubble',
  topic: 'Topic',
  coverage: [],
  sections: [],
  sourceNote: '',
  language: 'en',
  ...fixedWindow,
  channels: fixedChannels,
  posts: writerPosts(['A post about markets.']),
};

describe('writeDigest failure', () => {
  it('carries the usage of its paid calls', async () => {
    chatMock.mockReset();
    chatMock.mockResolvedValue({ text: 'not json', model: 'w/m', usage: { inputTokens: 100, outputTokens: 10, costUsd: 0.25 } });
    const err = await writeDigest(input as never).catch((e: unknown) => e);
    expect(chatMock).toHaveBeenCalledTimes(2);
    expect(err).toBeInstanceOf(UnusableAnswer);
    expect((err as InstanceType<typeof UnusableAnswer>).usage).toEqual({ inputTokens: 200, outputTokens: 20, costUsd: 0.5 });
  });
});
