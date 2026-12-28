import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { WalkTopic } from '../src/shared/walkTopic.js';
import { appOf } from './helpers/appOf.js';

/** The interview's offer of a walk topic of its own, for a subject clearly narrower than the bubble (#92). */

let llm: Pipeline['llm'];
let app: FastifyInstance;
let reply: unknown;

beforeAll(async () => {
  ({ llm } = await loadPipeline());
  const { registerPlanner } = await import('../src/server/api/planner.js');
  app = appOf(registerPlanner);
});
beforeEach(() => {
  vi.mocked(llm.chat).mockReset();
  vi.mocked(llm.chat).mockImplementation(async (opts) => ({
    model: opts.model,
    usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.001 },
    text: typeof reply === 'string' ? reply : JSON.stringify(reply),
  }));
});

const lookup = (model: string | null = 'planner') => ({
  keywords: ['harbour'],
  factSheet: 'Channels about everything that happens in harbours.',
  sources: [],
  channels: [{ tgId: '1', username: 'alpha', title: 'Harbour life', participants: 10, verified: false, about: 'Ships, ports, tariffs, weather.', excerpts: [] }],
  searchCount: 0,
  costUsd: 0,
  warnings: [],
  model,
});
const summary = (topicStatement = 'Changes to harbour tariffs') => ({
  language: 'en',
  topicStatement,
  coverage: ['New tariffs'],
  sections: ['One', 'Two', 'Three'],
  filterRules: [],
  sourceNote: '',
  keywords: ['harbour'],
});
const suggest = async (body: object = {}) => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/planner/walk-topic',
    payload: { description: 'What the harbour channels say about tariffs', lookup: lookup(), summary: summary(), ...body },
  });
  return res.json() as { walkTopic: WalkTopic | null; costUsd: number };
};

describe('the offer of a walk topic', () => {
  it('is made when the subject is clearly narrower than the bubble', async () => {
    reply = { walkTopic: { topicStatement: 'Life in the harbours', coverage: ['Ports', 'Ships'] } };
    expect(await suggest()).toEqual({ walkTopic: { topicStatement: 'Life in the harbours', coverage: ['Ports', 'Ships'] }, costUsd: 0.001 });
    const [call] = vi.mocked(llm.chat).mock.calls[0]!;
    expect(call.system).toContain('clearly narrower');
    expect(call.user).toContain('Changes to harbour tariffs');
    expect(call.user).toContain('Ships, ports, tariffs, weather.');
  });

  it('is not made when the subject is as broad as the bubble', async () => {
    reply = { walkTopic: null };
    expect((await suggest({ summary: summary('Life in the harbours') })).walkTopic).toBeNull();
  });

  it('is not made when the model gives back the criteria, or nothing usable', async () => {
    reply = { walkTopic: { topicStatement: 'Changes to harbour tariffs', coverage: ['New tariffs'] } };
    expect((await suggest()).walkTopic).toBeNull();
    reply = 'no json here';
    expect(await suggest()).toMatchObject({ walkTopic: null });
  });

  it('takes an answer without a walk topic for a no, and doesn’t ask the model for one again', async () => {
    for (const none of [{}, { walkTopic: {} }, { walkTopic: { topicStatement: ' ', coverage: [] } }, { walkTopic: { topicStatement: '', coverage: ['Ports'] } }]) {
      vi.mocked(llm.chat).mockClear();
      reply = none;
      expect(await suggest()).toEqual({ walkTopic: null, costUsd: 0.001 });
      expect(llm.chat).toHaveBeenCalledTimes(1);
    }
  });

  it('rests on the channels that aren’t silent, and on the silent ones only if all are', async () => {
    reply = { walkTopic: null };
    const [alpha] = lookup().channels;
    const quiet = { ...alpha!, tgId: '2', title: 'Old news', excerpts: ['a post from long ago'], lastPost: 'none' };
    await suggest({ lookup: { ...lookup(), channels: [quiet, alpha] } });
    await suggest({ lookup: { ...lookup(), channels: [quiet] } });
    const [mixed, all] = vi.mocked(llm.chat).mock.calls.map(([c]) => c.user);
    expect(mixed).toContain('Harbour life');
    expect(mixed).not.toContain('a post from long ago');
    expect(all).toContain('a post from long ago');
  });

  it('is not asked for without the planner', async () => {
    expect(await suggest({ lookup: lookup(null) })).toEqual({ walkTopic: null, costUsd: 0 });
    expect(llm.chat).not.toHaveBeenCalled();
  });
});
