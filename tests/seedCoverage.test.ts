import { describe, expect, it, vi } from 'vitest';
import './helpers/realProjectsOracle.js';

/** Seed ranking and the brief's coverage (spec #38, ticket #44): coverage is added only when there is some. */

type Recorded = { system?: string; user: string };
const recorded: Recorded[] = [];
vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: '{"picks":[]}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, model: 'm' };
    }),
  };
});
vi.mock('../src/server/telegram.js', () => {
  const ch = { tgId: '1', username: 'ai_hub', title: 'AI Hub', participants: 9, verified: false, about: null, entity: null };
  return {
    searchChannels: vi.fn(async () => [ch]),
    describeChannel: vi.fn(async (c: unknown) => c),
    toCandidate: (c: unknown) => c,
  };
});

const { loadConfig } = await import('../src/server/config.js');
const { suggestSeeds } = await import('../src/server/planner.js');
loadConfig();

const base = { description: 'D', topicStatement: 'Applied AI.', keywords: ['ai news'] };
const requestOf = async (extra: object) => {
  recorded.length = 0;
  await suggestSeeds({ ...base, ...extra });
  return JSON.parse(recorded[0]!.user) as Record<string, unknown>;
};

describe('the keywords that are searched', () => {
  it('are trimmed, of 2 characters or more, each once, and the first six (#260)', async () => {
    const { searchChannels } = await import('../src/server/telegram.js');
    vi.mocked(searchChannels).mockClear();
    await suggestSeeds({ ...base, keywords: [' ai ', 'a', 'ai', '  ', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7'] });
    expect(vi.mocked(searchChannels).mock.calls.map(([k]) => k)).toEqual(['ai', 'b2', 'c3', 'd4', 'e5', 'f6']);
  });
});

describe('seed ranking', () => {
  it('adds the ranked coverage when the brief has some', async () => {
    expect((await requestOf({ coverage: ['Releases', 'Research'] })).coverage).toEqual(['Releases', 'Research']);
  });
  it('leaves the request as it was without coverage', async () => {
    for (const extra of [{}, { coverage: [] }]) {
      const req = await requestOf(extra);
      expect(Object.keys(req)).toEqual(['brief', 'description', 'channels']);
    }
  });
});
