import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';

/** writeDigest's per-call overrides, for the writer A/B script (spec #38, ticket #56): another model, another prompt pair. */

type Recorded = { model: string; system?: string; user: string };
const recorded: Recorded[] = [];
const REPLIES = ['not json', JSON.stringify({ title: 'A digest title', summary: 'A summary of the window.', sections: [{ id: 's', heading: 'H', blocks: [{ type: 'paragraph', text: 'Text.' }] }] })];

vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: REPLIES[Math.min(recorded.length - 1, REPLIES.length - 1)], usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.25 }, model: opts.model };
    }),
  };
});

const { writeDigest } = await import('../src/server/pipeline/writer.js');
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
  posts: writerPosts(['Some post text.']),
};

describe('writeDigest overrides', () => {
  beforeEach(() => {
    recorded.length = 0;
  });

  it('sends the given model and prompt pair, and its repair round builds on the given user prompt', async () => {
    const outcome = await writeDigest(input as never, { model: 'other/model', prompts: { system: 'OLD SYSTEM', user: 'OLD USER' } });
    expect(recorded).toHaveLength(2);
    expect(recorded.map((r) => r.model)).toEqual(['other/model', 'other/model']);
    expect(recorded[0]).toMatchObject({ system: 'OLD SYSTEM', user: 'OLD USER' });
    expect(recorded[1]!.user.startsWith('OLD USER\n\nYour previous answer was rejected')).toBe(true);
    expect(outcome.repaired).toBe(true);
    expect(outcome.model).toBe('other/model');
  });

  it('uses the config model and the live prompts without overrides', async () => {
    await writeDigest(input as never);
    expect(recorded[0]!.model).toBe('minimax/minimax-m4');
    expect(recorded[0]!.system).toContain('State facts directly');
  });
});
