import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ChatOptions } from '../src/server/llm.js';
import type { Digest, PostRecord, RunSummary } from '../src/shared/types.js';
import { channel, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** A digest is written from every selected post, which readers read in parts (#105). */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let loadConfig: typeof import('../src/server/config.js').loadConfig;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  ({ loadConfig } = await import('../src/server/config.js'));
  app = appOf(registerRuns, registerAnalyses, registerDigests);
});

const call = async <T>(method: 'GET' | 'POST', url: string) => {
  const res = await app.inject({ method, url });
  return { status: res.statusCode, body: res.json() as T };
};

/** Each post in words of its own, so that the prefilter drops none as a repeat of another. */
const text = (i: number, mark = '', length = 0) => {
  const word = (k: number) => `w${(i * 7919 + k * 104729).toString(36)}`;
  return `Report ${i} ${Array.from({ length: 12 + length }, (_, k) => word(k)).join(' ')} ${mark}`.trim();
};

function corpus(posts: { mark?: string; length?: number }[]): World {
  return {
    channels: { corpus: channel('60', 'corpus', 'Corpus') },
    similar: {},
    posts: { corpus: posts.map(({ mark, length }, i) => ({ text: text(i + 1, mark, length), views: 1000 - i })) },
  };
}

function configure(edits: [string, string][] = []) {
  const file = path.join(tmp, 'config-digest-readers.yaml');
  fs.writeFileSync(file, patchedConfig([['maxConcurrency: 4', 'maxConcurrency: 1'], ...edits]));
  process.env.CONFIG_PATH = file;
  loadConfig();
}

beforeEach(() => configure());

async function run(world: World, name = 'Readers'): Promise<RunSummary> {
  setWorld(world);
  const project = db.createProject({
    name,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour rules', coverage: ['tariffs'] },
    seeds: [world.channels.corpus!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 500, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
  });
  vi.mocked(llm.chat).mockClear();
  return waitForRun(db, (await startRun(project.id)).runId);
}

const requests = () => vi.mocked(llm.chat).mock.calls.map(([o]) => o);
const readerRequests = () => requests().filter((o) => o.system?.startsWith('You are the filtering editor'));
const writerRequests = () => requests().filter((o) => o.model === 'test/writer');
const postsSent = () => readerRequests().flatMap((o) => (JSON.parse(o.user) as { posts: { text: string }[] }).posts.map((p) => p.text));
const digestOf = async (r: RunSummary) => (await call<{ digest: Digest }>('GET', `/api/digests/${r.digestId}`)).body.digest;
const listOf = (request: ChatOptions, heading: string) => {
  const at = request.user.indexOf(heading);
  const from = request.user.indexOf('[\n', at);
  const to = request.user.indexOf('\n]', from);
  return at < 0 ? [] : (JSON.parse(request.user.slice(from, to + 2)) as { id: string; text?: string; gist?: string }[]);
};

describe('the readers of a digest', () => {
  it('read every selected post, in parts, each in one request with its full text', async () => {
    configure([['partChars: 12000', 'partChars: 500']]);
    const done = await run(corpus(Array.from({ length: 30 }, (_, i) => ({ length: i % 4 ? 0 : 40 }))));
    expect(done.status, done.error ?? '').toBe('done');
    const stored = db.listPosts(done.selectionId!, { stage: 'jev' }).map((p) => p.text);
    expect(readerRequests().length).toBeGreaterThan(5);
    expect(postsSent().sort()).toEqual(stored.sort());
    expect(done.stats.reading).toMatchObject({ posts: 30, postsRead: 30, partsFailed: 0 });
    expect(done.stats.reading!.note).toBeUndefined();
    expect(done.stats.funnel).toMatchObject({ postsAfterLlm: 30, postsInFull: 30, postsAsGist: 0, postsInDigest: 30 });
  });

  it('keep each post’s gist, topic and importance where every page reads them', async () => {
    const done = await run(corpus([{ mark: '[imp=2]' }, {}]));
    const posts = (await call<{ posts: PostRecord[] }>('GET', `/api/runs/${done.id}/posts?stage=llm`)).body.posts;
    expect(posts.map((p) => p.llm)).toEqual(
      expect.arrayContaining([expect.objectContaining({ keep: true, topic: 'policy', importance: 2 }), expect.objectContaining({ importance: 4 })]),
    );
  });

  it('give the writer the most important posts in full and further ones as gists, within its budget', async () => {
    configure([['writerMaxInputChars: 60000', 'writerMaxInputChars: 6000']]);
    const done = await run(corpus(Array.from({ length: 60 }, (_, i) => ({ mark: i % 10 === 3 ? '[imp=5]' : '[imp=2]', length: 30 }))));
    expect(done.status, done.error ?? '').toBe('done');
    const [writer] = writerRequests();
    const full = listOf(writer!, 'Posts in full');
    const gists = listOf(writer!, 'Further posts, as gists');
    expect(full.length).toBeGreaterThan(3);
    expect(gists.length).toBeGreaterThan(3);
    expect(full.slice(0, 3).every((p) => p.text!.includes('[imp=5]'))).toBe(true);
    expect(JSON.stringify(full, null, 1).length + JSON.stringify(gists, null, 1).length).toBeLessThanOrEqual(6000);
    expect(done.stats.funnel).toMatchObject({ postsInFull: full.length, postsAsGist: gists.length, postsInDigest: full.length + gists.length });
    const digest = await digestOf(done);
    expect(digest.meta.postsInDigest).toBe(full.length + gists.length);
    expect(digest.meta.models.reader).toBe('test/filter');
    expect(digest.meta.note).toBeUndefined();
  });

  it('keep a post whose part failed, with its first words, and say so once', async () => {
    configure([['partChars: 12000', 'partChars: 300']]);
    const done = await run(corpus([{}, {}, { mark: '[filter=fail]' }, {}]));
    expect(done.status, done.error ?? '').toBe('done');
    const writer = writerRequests()[0]!;
    expect(listOf(writer, 'Posts (').length).toBe(4);
    const stored = db.listPosts(done.selectionId!, { stage: 'llm', analysisId: done.analysisId! });
    expect(stored).toHaveLength(4);
    const failed = stored.find((p) => p.text.includes('[filter=fail]'))!;
    expect(failed.llm).toMatchObject({ importance: 3, topic: '' });
    expect(failed.text.startsWith(failed.llm!.gist.replace(/…$/, ''))).toBe(true);
    expect(done.stats.reading).toMatchObject({ posts: 4, partsFailed: 1 });
    expect(done.stats.reading!.note).toMatch(/\d posts? (was|were) not read by a reader: 1 of \d+ parts failed \(reader failed on purpose\)\. .*first words/);
    expect((await digestOf(done)).meta.note).toBe(done.stats.reading!.note);
  });

  it.each([
    ['every part failed', '[filter=fail]', '1 of 1 part failed (reader failed on purpose)'],
    ['every answer left all posts out', '[omit]', 'the answers left them out'],
  ])('end the job before the writer when %s and the posts don’t all fit in full, with the way out', async (_, mark, why) => {
    const posts = Array.from({ length: 12 }, () => ({ mark, length: 30 }));
    configure([['writerMaxInputChars: 60000', 'writerMaxInputChars: 3000']]);
    const done = await run(corpus(posts), `Nothing read ${mark}`);
    expect(done.status).toBe('failed');
    expect(done.error).toContain(`No post was read by a reader: ${why}. No digest was written`);
    expect(done.error).toContain('choose “Write digest”');
    expect(done.stats.reading!.note).toBeUndefined();
    expect(writerRequests()).toEqual([]);

    // Where the writer reads every post itself, the digest is worth its price, and says what is missing.
    configure();
    const small = await run(corpus(posts), `Nothing read, all in full ${mark}`);
    expect(small.status, small.error ?? '').toBe('done');
    expect(small.stats.funnel).toMatchObject({ postsInFull: 12, postsAsGist: 0 });
    expect((await digestOf(small)).meta.note).toContain(`12 posts were not read by a reader: ${why}.`);
  });

  it('name their model in the document, as the filter model was', async () => {
    const digest = await digestOf(await run(corpus([{}, {}])));
    expect(digest.html).toMatch(/<dt>Models<\/dt><dd>test\/writer · test\/filter · /);
  });

  it('ask at most four times about one part, however it goes wrong, and never in halves', async () => {
    configure([['partChars: 12000', 'partChars: 300']]);
    const chat = vi.mocked(llm.chat);
    const original = chat.getMockImplementation()!;
    const asked = new Map<string, ChatOptions[]>();
    chat.mockImplementation(async (o) => {
      if (!o.system?.startsWith('You are the filtering editor')) return original(o);
      const posts = JSON.stringify(JSON.parse(o.user.split('\n\nYour previous answer')[0]!).posts);
      const before = asked.get(posts) ?? [];
      asked.set(posts, [...before, o]);
      const usage = { inputTokens: 10, outputTokens: 10, costUsd: 0.0001 };
      if (before.length === 0) throw Object.assign(new Error('no answer in time'), { noAnswer: 'time_limit' });
      if (before.length === 1) return { model: o.model, text: '{"items":[', usage, cutOff: { maxTokens: o.maxTokens! } };
      return { model: o.model, text: 'no list at all', usage };
    });
    const done = await run(corpus([{}, {}, {}, {}]), 'Every way of failing').finally(() => chat.mockImplementation(original));
    expect(done.status, done.error ?? '').toBe('done');
    const { parts, partsFailed } = done.stats.reading!;
    expect(parts).toBeGreaterThan(1);
    expect(partsFailed).toBe(parts);
    expect([...asked.values()].map((all) => all.length)).toEqual(Array(parts).fill(4));
    expect([...asked.keys()].flatMap((posts) => JSON.parse(posts) as unknown[])).toHaveLength(4);
    expect(Math.max(...[...asked.values()].flat().map((o) => o.maxTokens!))).toBeLessThanOrEqual(32_000);
  });

  it('count the posts that an answer left out', async () => {
    const done = await run(corpus([{}, { mark: '[omit]' }, {}]));
    expect(done.stats.reading).toMatchObject({ posts: 3, postsRead: 2, partsFailed: 0 });
    expect(done.stats.reading!.note).toContain('1 post was not read by a reader: the answers left it out.');
    const part = db.getDb().prepare('SELECT state, posts, read_posts FROM analysis_parts WHERE analysis_id = ?').get(done.analysisId!);
    expect({ ...part }).toEqual({ state: 'read', posts: 3, read_posts: 2 });
  });

  it.each([
    [401, 'key'],
    [402, 'credit'],
  ])('end the job with the reason on a refusal with status %i, before the writer is asked', async (status) => {
    const chat = vi.mocked(llm.chat);
    const original = chat.getMockImplementation()!;
    chat.mockImplementation(async (o) => {
      if (o.system?.startsWith('You are the filtering editor')) throw Object.assign(new Error('OpenRouter refused the request'), { status });
      return original(o);
    });
    const done = await run(corpus([{}, {}]), `Refused ${status}`);
    chat.mockImplementation(original);
    expect(done.status).toBe('failed');
    expect(done.error).toBe('Reading stopped: OpenRouter refused the request');
    expect(writerRequests()).toEqual([]);
    expect(done.digestId).toBeNull();
  });

  it('charge what the readers cost', async () => {
    const done = await run(corpus([{}, {}]));
    expect(done.stats.cost.chatCalls).toBe(3); // one reader, the writer, the proofreader
    expect(done.stats.cost.chatCostUsd).toBeCloseTo(0.0015);
  });

  it('are asked with their own effort, which the writer’s doesn’t move', async () => {
    const { writeGlobalSettings } = await import('../src/server/appSettings.js');
    writeGlobalSettings({ reasoningEffort: 'high', readerReasoningEffort: 'minimal' });
    try {
      const done = await run(corpus([{}, {}]));
      expect(readerRequests().map((o) => o.reasoningEffort)).toEqual(['minimal']);
      expect(writerRequests()[0]!.reasoningEffort).not.toBe('minimal');
      const snapshot = db.analysisSnapshot(done.analysisId!);
      expect(snapshot).toMatchObject({ reasoningEffort: { recorded: 'high' }, readerReasoningEffort: { recorded: 'minimal' } });
    } finally {
      writeGlobalSettings({ reasoningEffort: null, readerReasoningEffort: null });
    }
  });

  it('are the same readers in a digest written from the selection, which can be cancelled while they read', async () => {
    const done = await run(corpus([{}, {}]));
    const [theirs] = readerRequests();
    vi.mocked(llm.chat).mockClear();
    const res = await call<{ runId: string }>('POST', `/api/selections/${done.selectionId}/digests`);
    const job = await waitForRun(db, res.body.runId);
    expect(job.status, job.error ?? '').toBe('done');
    expect(readerRequests()).toEqual([theirs]);

    const chat = vi.mocked(llm.chat);
    const original = chat.getMockImplementation()!;
    let jobId = '';
    chat.mockImplementation(async (o) => {
      if (o.system?.startsWith('You are the filtering editor')) (await import('../src/server/runs.js')).cancelRun(jobId);
      return original(o);
    });
    chat.mockClear();
    jobId = (await call<{ runId: string }>('POST', `/api/selections/${done.selectionId}/digests`)).body.runId;
    const cancelled = await waitForRun(db, jobId);
    chat.mockImplementation(original);
    expect(cancelled.status).toBe('cancelled');
    expect(writerRequests()).toEqual([]);
  });
});
