import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ChatOptions } from '../src/server/llm.js';
import type { DigestPromptView } from '../src/shared/digestLength.js';
import type { Digest, Project, RunSummary } from '../src/shared/types.js';
import { channel, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** A digest can be short, medium or long, with a project's own instructions (#112), over the HTTP API. */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let loadConfig: typeof import('../src/server/config.js').loadConfig;
let setSecret: typeof import('../src/server/secrets.js').setSecret;

function configure(edits: [string, string][] = []) {
  const file = path.join(tmp, 'config-digest-length.yaml');
  fs.writeFileSync(file, patchedConfig([['maxConcurrency: 4', 'maxConcurrency: 1'], ...edits]));
  process.env.CONFIG_PATH = file;
  loadConfig();
}

/** The writer's model as the list of models names it. */
const listed = (maxOutput: number | null) => ({
  chat: ['test/writer', 'test/filter'].map((id) => ({ id, name: id, contextLength: 1_000_000, maxOutput, promptPrice: 1, completionPrice: 3, description: '' })),
  decisions: [],
});

beforeAll(async () => {
  ({ loadConfig } = await import('../src/server/config.js'));
  configure();
  ({ db, startRun, llm } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerPrompts } = await import('../src/server/api/prompts.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerDigestPrompt } = await import('../src/server/analyses/digestPromptRoutes.js');
  setSecret = (await import('../src/server/secrets.js')).setSecret;
  app = appOf(registerProjects, registerStartRun, registerAnalyses, registerPrompts, registerDigests, registerDigestPrompt);
});

beforeEach(() => {
  configure();
  setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockResolvedValue(listed(500_000));
});

const call = async <T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

const text = (i: number) => `Report ${i} ${Array.from({ length: 40 }, (_, k) => `w${(i * 7919 + k * 104729).toString(36)}`).join(' ')}`;
const world: World = {
  channels: { corpus: channel('60', 'corpus', 'Corpus') },
  similar: {},
  posts: { corpus: Array.from({ length: 80 }, (_, i) => ({ text: text(i + 1), views: 1000 - i })) },
};

const settings = { depth: 0, lookbackHours: 720, postsPerChannel: 400, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' };
let count = 0;

async function project(): Promise<Project> {
  return db.createProject({
    name: `Length ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour rules', coverage: ['tariffs'] },
    seeds: [world.channels.corpus!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings,
  });
}

/** A project with a selection, made by a run that ran nothing. */
async function selected(): Promise<{ project: Project; selectionId: string }> {
  setWorld(world);
  const p = await project();
  const run = await waitForRun(db, (await startRun(p.id, { thenRun: 'nothing' })).runId);
  vi.mocked(llm.chat).mockClear();
  return { project: db.getProject(p.id)!, selectionId: run.selectionId! };
}

async function write(selectionId: string, body?: object): Promise<RunSummary> {
  vi.mocked(llm.chat).mockClear();
  const started = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, body);
  expect(started.status, started.body.error).toBe(202);
  return waitForRun(db, started.body.runId);
}

const requests = (): ChatOptions[] => vi.mocked(llm.chat).mock.calls.map(([o]) => o);
const writerRequest = () => requests().find((o) => o.model === 'test/writer')!;
const digestOf = async (r: RunSummary) => (await call<{ digest: Digest }>('GET', `/api/digests/${r.digestId}`)).body.digest;
const settingsOf = (p: Project) => db.getProject(p.id)!.settings;
const inputChars = () => JSON.stringify(writerRequest().user).length;

describe('a digest’s length', () => {
  it('decides what the writer is told, how much it reads and how much it may write', async () => {
    configure([['writerMaxInputChars: 60000', 'writerMaxInputChars: 12000']]);
    const { project: p, selectionId } = await selected();

    await write(selectionId);
    const medium = { system: writerRequest().system!, chars: inputChars(), room: writerRequest().maxTokens };
    expect(medium.system).toContain('at most ~900 words');
    expect(medium.room).toBe(16000);
    expect(writerRequest().timeoutMs).toBe(900_000);
    expect(settingsOf(p)).not.toHaveProperty('digestLength');

    await write(selectionId, { length: 'short' });
    expect(writerRequest().system).toContain('at most ~300 words');
    expect(writerRequest().maxTokens).toBe(16000);
    expect(inputChars()).toBeLessThan(medium.chars * 0.75);
    expect(settingsOf(p).digestLength).toBe('short');

    await write(selectionId, { length: 'long' });
    expect(writerRequest().system).toContain('about 2,500 words');
    expect(writerRequest().maxTokens).toBe(48000);
    expect(writerRequest().timeoutMs).toBe(24 * 60_000);
    expect(inputChars()).toBeGreaterThan(medium.chars * 1.5);
    expect(settingsOf(p).digestLength).toBe('long');

    // The last choice is what comes next.
    await write(selectionId);
    expect(writerRequest().system).toContain('about 2,500 words');
    // A choice of medium is remembered too.
    await write(selectionId, { length: 'medium' });
    expect(writerRequest().system).toBe(medium.system);
    expect(settingsOf(p).digestLength).toBe('medium');
  });

  it('is said by the digest, and by nothing from before', async () => {
    const { selectionId } = await selected();
    const short = await digestOf(await write(selectionId, { length: 'short' }));
    expect(short).toMatchObject({ length: 'short', meta: { length: 'short' } });
    expect(short.html).toContain('<span>short digest</span>');
    const medium = await digestOf(await write(selectionId, { length: 'medium' }));
    expect(medium.length).toBe('medium');
    // The stored document of a medium digest is as it was before the lengths.
    expect(medium.meta).not.toHaveProperty('length');
    const list = (await call<{ digests: Digest[] }>('GET', `/api/digests`)).body.digests;
    expect(list.find((d) => d.id === short.id)!.length).toBe('short');
    const made = await call<{ madeFrom: { snapshot: Record<string, unknown> } }>('GET', `/api/digests/${short.id}/made-from`);
    expect(made.body.madeFrom.snapshot).toMatchObject({
      length: { origin: 'recorded', recorded: 'short' },
      ownInstructions: { recorded: false },
      limits: { writerMaxTokens: { recorded: 16000 }, writerMaxInputChars: { recorded: 30000 } },
    });
  });

  it('gives a long digest the room of llm.writerMaxTokens where that is more', async () => {
    configure([['writerMaxTokens: 16000', 'writerMaxTokens: 60000']]);
    const { selectionId } = await selected();
    await write(selectionId, { length: 'long' });
    expect(writerRequest().maxTokens).toBe(60000);
    expect(writerRequest().timeoutMs).toBe(30 * 60_000);
  });

  it('keeps its own room where llm.writerMaxTokens is lower, and a medium one takes the setting', async () => {
    configure([['writerMaxTokens: 16000', 'writerMaxTokens: 8000']]);
    const { selectionId } = await selected();
    await write(selectionId, { length: 'long' });
    expect(writerRequest().maxTokens).toBe(48000);
    await write(selectionId, { length: 'medium' });
    expect(writerRequest().maxTokens).toBe(8000);
  });

  it('asks a model with a smaller limit of its own for no more, and says so before the start', async () => {
    vi.spyOn(llm, 'listModels').mockResolvedValue(listed(20000));
    const { selectionId } = await selected();
    const view = await call<DigestPromptView>('GET', `/api/selections/${selectionId}/digest-prompt`);
    expect(view.body.choices.find((c) => c.length === 'long')!.warning).toMatch(/test\/writer writes at most 20,000 tokens/);
    expect(view.body.choices.find((c) => c.length === 'medium')!.warning).toBeUndefined();
    await write(selectionId, { length: 'long' });
    expect(writerRequest().maxTokens).toBe(20000);

    // Also where the setting is above what the model writes.
    configure([['writerMaxTokens: 16000', 'writerMaxTokens: 60000']]);
    for (const length of ['long', 'medium']) {
      await write(selectionId, { length });
      expect(writerRequest().maxTokens).toBe(20000);
    }
  });

  it('advises a shorter digest only where one fits the model', async () => {
    const { selectionId } = await selected();
    const warnings = async (maxOutput: number) => {
      vi.spyOn(llm, 'listModels').mockResolvedValue(listed(maxOutput));
      const { body } = await call<DigestPromptView>('GET', `/api/selections/${selectionId}/digest-prompt`);
      return body.choices.map((c) => c.warning);
    };
    expect((await warnings(20000))[2]).toContain('Choose a shorter one or another writer model.');
    for (const warning of await warnings(8000)) expect(warning).toContain('Choose another writer model.');
  });

  it('asks for a cut-off answer again within what the model writes, and says so when that is not enough', async () => {
    vi.spyOn(llm, 'listModels').mockResolvedValue(listed(20000));
    const { selectionId } = await selected();
    const fallback = vi.mocked(llm.chat).getMockImplementation()!;
    vi.mocked(llm.chat).mockImplementation(async (opts) =>
      opts.model === 'test/writer'
        ? { model: opts.model, text: '{"title":"Cut', cutOff: { maxTokens: opts.maxTokens ?? null }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } }
        : fallback(opts),
    );
    try {
      const rooms = async (length: string) => {
        const { error } = await write(selectionId, { length });
        return { error, rooms: requests().filter((o) => o.model === 'test/writer').map((o) => o.maxTokens) };
      };
      const medium = await rooms('medium');
      expect(medium.rooms).toEqual([16000, 20000]);
      expect(medium.error).toContain('and this model writes at most 20,000');
      expect(medium.error).not.toContain('Raise llm.writerMaxTokens');
      expect((await rooms('long')).rooms).toEqual([20000]);
    } finally {
      vi.mocked(llm.chat).mockImplementation(fallback);
    }
  });

  it('is proofread in its own room, or in all that the proofreader’s model writes', async () => {
    const { selectionId } = await selected();
    const proofreading = () => requests().filter((o) => o.model === 'test/filter').at(-1)!;
    await write(selectionId, { length: 'long' });
    expect(proofreading().maxTokens).toBe(48000);
    const { chat, decisions } = listed(500_000);
    vi.spyOn(llm, 'listModels').mockResolvedValue({ chat: chat.map((m) => (m.id === 'test/filter' ? { ...m, maxOutput: 30000 } : m)), decisions });
    await write(selectionId, { length: 'long' });
    expect(proofreading().maxTokens).toBe(30000);
    expect(writerRequest().maxTokens).toBe(48000);
  });

  it('is replayed by the scripts as it was asked for, with the instructions of its time', async () => {
    const { project: p, selectionId } = await selected();
    await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: 'Short entries.' } });
    const run = await write(selectionId, { length: 'long' });
    const asked = writerRequest();
    await call('PATCH', `/api/projects/${p.id}`, { settings: p.settings });
    const { replayWriterInput } = await import('../src/server/pipeline/replay.js');
    const { writeDigest } = await import('../src/server/pipeline/writer.js');
    vi.mocked(llm.chat).mockClear();
    await writeDigest((await replayWriterInput(run.id)).input);
    const { system, user, maxTokens, timeoutMs } = asked;
    expect(writerRequest()).toMatchObject({ system, user, maxTokens, timeoutMs });
  });

  it('says what to do when a long digest still doesn’t fit', async () => {
    const { selectionId } = await selected();
    const fallback = vi.mocked(llm.chat).getMockImplementation()!;
    vi.mocked(llm.chat).mockImplementation(async (opts) =>
      opts.model === 'test/writer'
        ? { model: opts.model, text: '{"title":"Cut', cutOff: { maxTokens: opts.maxTokens ?? null }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } }
        : fallback(opts),
    );
    const run = await write(selectionId, { length: 'long' });
    vi.mocked(llm.chat).mockImplementation(fallback);
    expect(run.status).toBe('failed');
    expect(run.error).toContain('longer than the limit of 48,000 tokens (thinking included), which is the room of a long digest.');
    expect(run.error).toContain('choose a shorter digest');
    expect(run.error).toContain('above 48,000');
  });

  it('refuses a length that isn’t one', async () => {
    const { selectionId } = await selected();
    const res = await call('POST', `/api/selections/${selectionId}/digests`, { length: 'huge' });
    expect(res.status).toBe(400);
  });

  it('is chosen for “Run now” too, where the digest follows', async () => {
    setWorld(world);
    const p = await project();
    vi.mocked(llm.chat).mockClear();
    const res = await call<{ runId: string }>('POST', `/api/projects/${p.id}/runs`, { digestLength: 'short' });
    const run = await waitForRun(db, res.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(writerRequest().system).toContain('at most ~300 words');
    expect(run.stats.digestLength).toBe('short');
    expect(settingsOf(p).digestLength).toBe('short');
  });

  it('comes with its cost, as a range, for each length', async () => {
    const { selectionId } = await selected();
    const { body } = await call<DigestPromptView>('GET', `/api/selections/${selectionId}/digest-prompt`);
    expect(body.length).toBe('medium');
    const [short, medium, long] = body.choices;
    for (const c of body.choices) expect(c.costHighUsd!).toBeGreaterThan(c.costUsd!);
    expect(medium!.costHighUsd!).toBeGreaterThan(short!.costHighUsd!);
    expect(long!.costHighUsd!).toBeGreaterThan(medium!.costHighUsd!);
    expect(requests()).toHaveLength(0);
  });
});

describe('a project’s own instructions for the digest', () => {
  const own = 'Write like a ship’s log. Short entries.';

  it('reach the writer with the fixed parts, and are kept in the snapshot', async () => {
    const { project: p, selectionId } = await selected();
    const patched = await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: own } });
    expect(patched.status).toBe(200);
    const digest = await digestOf(await write(selectionId));
    expect(writerRequest().system).toContain(own);
    expect(writerRequest().system).not.toContain('no hype, no filler');
    expect(writerRequest().system).toContain('Return JSON only');
    const made = await call<{ madeFrom: { snapshot: Record<string, unknown> } }>('GET', `/api/digests/${digest.id}/made-from`);
    expect(made.body.madeFrom.snapshot).toMatchObject({ writerInstructions: { recorded: own }, ownInstructions: { recorded: true } });
  });

  it('are shown beside the fixed parts, with the original', async () => {
    const { project: p } = await selected();
    const before = (await call<DigestPromptView>('GET', `/api/projects/${p.id}/digest-prompt`)).body;
    expect(before.own).toBeNull();
    expect(before.original).toContain('no hype, no filler');
    expect(before.fixed.citing).toContain('Quote only with the `quote` block');
    expect(before.fixed.form).toContain('Return JSON only');
    expect(before.wording).toBeGreaterThan(0);
    await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: '' } });
    expect((await call<DigestPromptView>('GET', `/api/projects/${p.id}/digest-prompt`)).body.own).toBe('');
  });

  it('are not stored as a copy when they are the original, and “back to the original” removes them', async () => {
    const { project: p } = await selected();
    const { original } = (await call<DigestPromptView>('GET', `/api/projects/${p.id}/digest-prompt`)).body;
    await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: `  ${original}\n` } });
    expect(settingsOf(p)).not.toHaveProperty('digestInstructions');
    await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: own } });
    await call('PATCH', `/api/projects/${p.id}`, { settings: p.settings });
    expect(settingsOf(p)).not.toHaveProperty('digestInstructions');
  });

  it('have a limit', async () => {
    const { project: p } = await selected();
    const res = await call('PATCH', `/api/projects/${p.id}`, { settings: { ...p.settings, digestInstructions: 'x'.repeat(10_001) } });
    expect(res).toMatchObject({ status: 400, body: { error: 'The instructions for the digest have at most 10,000 characters.' } });
  });

  it('leave a project from before as it is until the user chooses', async () => {
    const { project: p, selectionId } = await selected();
    await write(selectionId);
    const after = settingsOf(p);
    expect(Object.keys(after).sort()).toEqual(Object.keys({ ...settings, thenRun: '' }).sort());
    await call('PATCH', `/api/projects/${p.id}`, { settings: after });
    expect(settingsOf(p)).toEqual(after);
  });

  it('list the digest among the supplied prompts, with its wording number', async () => {
    const { body } = await call<{ digest: { name: string; wording: number } }>('GET', '/api/prompts');
    expect(body.digest).toMatchObject({ name: 'Digest', wording: expect.any(Number) });
  });
});

describe('a post worth reading with no sentence of its own', () => {
  it('is named in the run’s log by its place, without a word of it', async () => {
    const fake = vi.mocked(llm.chat).getMockImplementation()!;
    vi.mocked(llm.chat).mockImplementation(async (opts: ChatOptions) => {
      if (opts.model !== 'test/writer') return fake(opts);
      const res = await fake(opts);
      const doc = JSON.parse(res.text) as { notable: unknown[] };
      return { ...res, text: JSON.stringify({ ...doc, notable: [{ postId: 'q0', why: '«Unsaid words»' }] }) };
    });
    try {
      const { selectionId } = await selected();
      const done = await write(selectionId);
      const log = db.listEvents(done.id).map((e) => e.message).filter((m) => m.startsWith('Left out'));
      expect(log).toEqual(['Left out for want of a sentence of its own: entry 1 of the posts worth opening.']);
      expect((await digestOf(done)).doc.notable).toEqual([]);
    } finally {
      vi.mocked(llm.chat).mockImplementation(fake);
    }
  });
});

describe('the cost said before a digest', () => {
  it('counts a first try the writer spends on thinking, and the second that writes', async () => {
    const { getConfig } = await import('../src/server/config.js');
    const { writerCost } = await import('../src/server/pipeline/digestEstimate.js');
    const perToken = { prompt: 0, completion: 1_000_000 };
    const free = { prompt: 0, completion: 0 };
    configure();
    const range = writerCost(getConfig(), { reader: free, writer: perToken, proofread: free }, 'medium', null, 16_000)!;
    // As measured on a real selection: 16,000 tokens of thinking alone, then 12,704 that held the digest.
    expect(range.costHighUsd).toBeGreaterThanOrEqual(16_000 + 12_704);
    expect(range.costUsd).toBeLessThan(16_000);
    // A long one too: its first try can go into thinking whole, and is asked again in the same room.
    const long = writerCost(getConfig(), { reader: free, writer: perToken, proofread: free }, 'long', null, 48_000)!;
    expect(long.costHighUsd).toBeGreaterThanOrEqual(48_000 + 2_500 * 3);
  });

  it('expects on the Claude subscription the tokens that the dollars count on OpenRouter', async () => {
    const { switchChatModels } = await import('../src/server/appSettings.js');
    const { selectionId } = await selected();
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    const list = listed(500_000);
    vi.spyOn(llm, 'listModels').mockResolvedValue({ ...list, chat: list.chat.map((m) => ({ ...m, promptPrice: 1, completionPrice: 1 })) });
    const { projectId } = db.selectionRecord(selectionId)!;
    const choices = async (of = `selections/${selectionId}`) => (await call<DigestPromptView>('GET', `/api/${of}/digest-prompt`)).body;
    const open = await choices();
    const openBefore = await choices(`projects/${projectId}`);
    switchChatModels(true);
    const claude = await choices();
    const claudeBefore = await choices(`projects/${projectId}`);
    switchChatModels(false);
    const [before, after] = [open.choices[0]!, claude.choices[0]!];
    expect([open.subscription, claude.subscription, before.tokens]).toEqual([undefined, true, undefined]);
    expect([after.costUsd, after.costHighUsd]).toEqual([0, 0]);
    // Claude Code's own 600 tokens a request: the readers' three parts, the writer and the proofreader.
    expect(after.tokens).toBe(Math.round(before.costUsd! * 1e6) + 600 * 5);
    // Before a walk only the writer and the proofreader can be reckoned with.
    expect(claudeBefore.choices[0]!.tokens).toBe(Math.round(openBefore.choices[0]!.costUsd! * 1e6) + 600 * 2);
  });

  it('holds what the readers of three real digests wrote', async () => {
    const { digestCost } = await import('../src/server/pipeline/digestEstimate.js');
    const { getConfig } = await import('../src/server/config.js');
    const { shapeOfSelection } = await import('../src/server/analyses/job.js');
    configure();
    const { project: p, selectionId } = await selected();
    const shape = shapeOfSelection(selectionId, db.selectionRecord(selectionId)!, p, 'medium');
    const [post] = db.listPosts(selectionId, { stage: 'jev' });
    const perToken = { prompt: 0, completion: 1_000_000 };
    const free = { prompt: 0, completion: 0 };
    // Posts, characters of each, and the tokens all their readers wrote: real runs with effort low.
    for (const [posts, chars, wrote] of [[67, 700, 6_200], [360, 1_000, 29_600], [1_015, 775, 74_300]] as const) {
      const { costUsd, costHighUsd } = digestCost(getConfig(), { reader: perToken, writer: free, proofread: free }, {
        snapshot: shape.snapshot,
        length: 'medium',
        instructions: null,
        room: 16_000,
        posts: Array.from({ length: posts }, (_, i) => ({ ...post!, id: i + 1, msgId: i + 1, text: 'word '.repeat(chars / 5) })),
      });
      expect(costUsd!).toBeLessThan(wrote);
      expect(costHighUsd!).toBeGreaterThan(wrote);
      expect(costHighUsd!).toBeLessThan(wrote * 4);
    }
  });
});
