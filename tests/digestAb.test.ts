import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { normalise } from './helpers/runLedgerOracle.js';

// The dates of the posts go into the requests, which are compared with those of 0.5.0.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import { channel, defaultWorld, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';

/** The script that writes the old and the new digest from the same posts (#105, scripts/digest-ab.ts). */

let pipeline: Pipeline;
let ab: typeof import('../scripts/writerAb/digestAb.js');
let selectionId: string;

beforeAll(async () => {
  pipeline = await loadPipeline();
  const file = path.join(tmp, 'config-digest-ab.yaml');
  fs.writeFileSync(file, patchedConfig([['maxConcurrency: 4', 'maxConcurrency: 1']]));
  process.env.CONFIG_PATH = file;
  (await import('../src/server/config.js')).loadConfig();
  ab = await import('../scripts/writerAb/digestAb.js');
  setWorld(defaultWorld);
  const seed = defaultWorld.channels.alpha as ReturnType<typeof channel>;
  const project = pipeline.db.createProject({
    name: 'Corpus fixture-run',
    brief: {
      description: 'Channels about central banks and payments',
      answers: [],
      keywords: ['central bank'],
      topicStatement: 'Central bank policy and payment regulation',
      exclusions: ['memes'],
    },
    seeds: [{ tgId: seed.tgId, username: seed.username, title: seed.title, participants: seed.participants }],
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
  });
  const run = await waitForRun(pipeline.db, (await pipeline.startRun(project.id)).runId);
  selectionId = run.selectionId!;
});

const sent = () =>
  vi.mocked(pipeline.llm.chat).mock.calls.map(([opts]) => {
    const { model, system, user, ...options } = opts;
    return JSON.parse(JSON.stringify(normalise({ model, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: user }], options })));
  });

describe('the old digest', () => {
  it('asks the models exactly what release 0.5.0 asked them', async () => {
    vi.mocked(pipeline.llm.chat).mockClear();
    const { OLD_SETTINGS } = await import('../scripts/writerAb/old050/settings.js');
    await ab.oldDigest(ab.selectionContext(selectionId), { ...OLD_SETTINGS, filterStage: 'always' });
    const release = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'writerAb050', 'fixture-run.json'), 'utf8'));
    expect(sent()).toEqual(release.chatCalls);
  });
});

describe('the comparison', () => {
  // Several digests are written and compared: about a second and a half alone, past the usual 5 beside other work.
  it('writes both from the same posts, the asked number of times, and reports them side by side', { timeout: 20_000 }, async () => {
    vi.mocked(pipeline.llm.chat).mockClear();
    const result = await ab.compareDigests(ab.selectionContext(selectionId), { times: 2, limitUsd: 1 });
    expect(result.digests.map((d) => `${d.way} ${d.round}`)).toEqual(['old 1', 'new 1', 'old 2', 'new 2']);
    for (const d of result.digests) {
      // A small corpus, so 0.5.0 writes without its filter model; the readers read all of it.
      expect(d).toMatchObject({ error: null, deadLinks: 0, postsRead: d.way === 'old' ? 0 : 7, postsGiven: 7 });
      expect(d.spent!.writer.costUsd).toBeGreaterThan(0);
      expect(d.spent!.readers.costUsd > 0).toBe(d.way === 'new');
      expect(d.words).toBeGreaterThan(0);
    }
    expect(result.stopped).toBeNull();
    const report = ab.renderDigestAb(result);
    for (const text of ['old 1', 'new 2', 'Spelling errors', 'Links that lead nowhere', 'Posts cited', 'Cost']) expect(report).toContain(text);
    // The database is left as it was: no new digest, run or analysis.
    expect(pipeline.db.listRuns()).toHaveLength(1);
  });

  it('gives the tokens beside every amount, the readers’ and the writer’s apart', async () => {
    const usage = { inputTokens: 12_000, outputTokens: 3000, costUsd: 0.01 };
    expect(ab.amount(usage)).toBe('0.0100 USD (12,000 in, 3,000 out, thinking not reported)');
    expect(ab.amount({ ...usage, thinkingTokens: 2000 })).toBe('0.0100 USD (12,000 in, 3,000 out, 2,000 of them thinking)');
    const result = await ab.compareDigests(ab.selectionContext(selectionId), { times: 1, limitUsd: 1 });
    const { readers, writer, proofreader } = result.digests[1]!.spent!;
    const report = ab.renderDigestAb(result);
    expect(report).toContain(`| new 1 | ${[readers, writer, proofreader].map(ab.amount).join(' | ')} |`);
    expect(report).toContain(`Total cost of what was written now: ${ab.amount(result.total)}.`);
    // No amount stands without its tokens.
    expect(report.match(/\d\.\d{4}(?! USD \()/g)).toBeNull();
  });

  it('says which requests failed on either side, and counts no post of theirs as read', async () => {
    const chat = vi.mocked(pipeline.llm.chat);
    const original = chat.getMockImplementation()!;
    chat.mockImplementation(async (o) => {
      if (o.system?.startsWith('You are the filtering editor')) throw new Error('the connection broke');
      if (o.system?.startsWith('You are a proofreader')) throw new Error('no proofreader');
      return original(o);
    });
    const { OLD_SETTINGS } = await import('../scripts/writerAb/old050/settings.js');
    const ctx = ab.selectionContext(selectionId);
    try {
      const troubles: string[] = [];
      const old = await ab.oldDigest(ctx, { ...OLD_SETTINGS, filterStage: 'always' }, { charge() {}, trouble: (t) => troubles.push(t) });
      expect(old.postsRead).toBe(0);
      expect(troubles).toEqual(['batch 1 of 1 of the filter model failed: the connection broke', 'it wasn’t proofread: no proofreader']);
      const result = await ab.compareDigests(ctx, { times: 1, limitUsd: 1 });
      expect(result.digests[1]).toMatchObject({ way: 'new', error: null, postsRead: 0 });
      const report = ab.renderDigestAb(result);
      expect(report).toContain('## What went wrong on the way');
      expect(report).toContain('- new 1: part 1 of 1 failed: the connection broke');
    } finally {
      chat.mockImplementation(original);
    }
    expect(ab.renderDigestAb(await ab.compareDigests(ctx, { times: 1, limitUsd: 1 }))).not.toContain('went wrong');
  });

  it('stops at the limit and says so', async () => {
    const result = await ab.compareDigests(ab.selectionContext(selectionId), { times: 3, limitUsd: 0.0001 });
    expect(result.digests.length).toBeLessThan(6);
    expect(result.stopped).toContain('limit');
  });

  // Several digests are written and compared: about a second and a half alone, past the usual 5 beside other work.
  it('counts with the dearest digest so far, so that one that costs more than the estimate doesn’t carry the next past the limit', { timeout: 20_000 }, async () => {
    const one = await ab.compareDigests(ab.selectionContext(selectionId), { times: 1, limitUsd: 1 });
    // Room for a round and a half; an estimate far too low would let a fourth digest begin.
    const limitUsd = one.total.costUsd * 1.75;
    const result = await ab.compareDigests(ab.selectionContext(selectionId), { times: 3, limitUsd, estimate: { old: 0, new: 0 } });
    expect(result.total.costUsd).toBeLessThanOrEqual(limitUsd);
    expect(result.stopped).toContain('limit');
  });

  it('counts spelling errors in the language of the posts when the project leaves the language open', async () => {
    const context = ab.selectionContext(selectionId);
    context.shape.language = 'auto';
    expect((await ab.newDigest(context)).language).toBe('en');
  });

  it('estimates the cost from the prices of the models before it starts', () => {
    const price = { promptPrice: 1, completionPrice: 2 };
    const estimate = ab.estimateUsd(ab.selectionContext(selectionId), () => price);
    expect(estimate.old).toBeGreaterThan(0);
    expect(estimate.new).toBeGreaterThan(0);
    expect(ab.estimateUsd(ab.selectionContext(selectionId), () => null)).toMatchObject({ unpriced: expect.arrayContaining(['test/writer']) });
  });

  it('estimates the readers with their own effort, and the old filter model with the project’s', async () => {
    const { writeGlobalSettings } = await import('../src/server/appSettings.js');
    const readers = (efforts: Parameters<typeof writeGlobalSettings>[0]) => {
      writeGlobalSettings(efforts);
      const { old, new: today } = ab.estimateUsd(ab.selectionContext(selectionId), () => ({ promptPrice: 1, completionPrice: 2 })).byStage;
      return [old.readers, today.readers] as const;
    };
    try {
      const [old, today] = readers({ reasoningEffort: 'low', readerReasoningEffort: 'low' });
      expect(readers({ reasoningEffort: 'low', readerReasoningEffort: 'high' })).toEqual([old, expect.closeTo(today + (7 * 30 * 2) / 1_000_000, 10)]);
      expect(readers({ reasoningEffort: 'high', readerReasoningEffort: 'low' })).toEqual([expect.closeTo(old + (7 * 30 * 2) / 1_000_000, 10), today]);
    } finally {
      writeGlobalSettings({ reasoningEffort: null, readerReasoningEffort: null });
    }
  });
});

describe('new digests beside the stored one', () => {
  it('writes only new ones, counts only them, and says what the stored one is and what nobody knows of it', async () => {
    vi.mocked(pipeline.llm.chat).mockClear();
    const ctx = ab.selectionContext(selectionId);
    const result = await ab.compareDigests(ctx, { times: 2, limitUsd: 1, newOnly: true, estimate: { old: 5, new: 0 } });
    expect(result.digests.map((d) => `${d.way} ${d.round}`)).toEqual(['stored 0', 'new 1', 'new 2']);
    const [stored, ...written] = result.digests;
    const digest = pipeline.db.listDigests()[0]!;
    expect(stored).toMatchObject({ postsGiven: digest.meta.postsInDigest, postsRead: 7, language: 'en', givenInFull: null, spent: null, seconds: null });
    expect(stored!.doc!.title).toBe(digest.title);
    expect(stored!.words).toBeGreaterThan(0);
    const usd = written.flatMap((d) => Object.values(d.spent!)).reduce((sum, u) => sum + u.costUsd, 0);
    expect(result.total.costUsd).toBeCloseTo(usd, 10);
    expect(result.stopped).toBeNull();

    const report = ab.renderDigestAb(result);
    expect(report).toContain(`was not written now: made on 2025-03-14 12:00 UTC by version ${digest.meta.appVersion} of the app, with the writer ${digest.meta.models.writer}`);
    expect(report).toMatch(/\| stored \| \d+ \| \d+ \| \d+ \| 7 \| 7 \(not stored\) \| not stored \| not stored \|/);
    expect(report).toContain('| stored | not stored | not stored | not stored |');
    const { chatInputTokens } = pipeline.db.listRuns()[0]!.stats.cost;
    expect(report).toContain(`which walked the channels too, together: ${pipeline.db.listRuns()[0]!.stats.cost.chatCostUsd.toFixed(4)} USD (${chatInputTokens.toLocaleString('en-US')} in`);
    expect(report).not.toContain('release 0.5.0');
    // This one was made by the readers, which the report must not pass off as the old way.
    expect(report).toContain('so it is no old digest');
  });

  it('takes the newest digest of this selection', async () => {
    const { startDigestJob } = await import('../src/server/analyses/job.js');
    vi.setSystemTime(new Date('2025-03-15T12:00:00Z'));
    try {
      const started = startDigestJob(selectionId);
      if (!started.ok) throw new Error(started.error);
      const run = await waitForRun(pipeline.db, started.runId);
      const { digest, run: writtenBy } = ab.storedDigest(ab.selectionContext(selectionId));
      expect(digest.id).toBe(run.digestId);
      expect(writtenBy!.kind).toBe('digest');
      const { digests } = await ab.compareDigests(ab.selectionContext(selectionId), { times: 1, limitUsd: 0.000001, estimate: { old: 0, new: 1 }, newOnly: true });
      expect(digests).toHaveLength(1);
      expect(digests[0]!.seconds).toBe(run.stats.durationMs! / 1000);
    } finally {
      vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
    }
  });

  it('says that there is no stored digest before any model is asked', async () => {
    for (const { id } of pipeline.db.listDigests()) pipeline.db.deleteDigest(id);
    vi.mocked(pipeline.llm.chat).mockClear();
    await expect(ab.compareDigests(ab.selectionContext(selectionId), { times: 1, limitUsd: 1, newOnly: true })).rejects.toThrow('has no stored digest');
    expect(pipeline.llm.chat).not.toHaveBeenCalled();
  });
});

describe('a stricter selection', () => {
  it('has the posts that the app would keep with these thresholds, and asks nothing', async () => {
    const { startSelectionJob } = await import('../src/server/selections/job.js');
    const { readSource } = await import('../src/server/selections/source.js');
    const all = ab.selectionContext(selectionId).posts;
    const lower = pipeline.db.getDb().prepare("UPDATE selection_posts SET jev_json = json_set(jev_json, '$.relevance', 0.6) WHERE selection_id = ? AND post_id = ?");
    for (const p of all.slice(0, 3)) lower.run(selectionId, p.id!);
    const thresholds = { relevanceThreshold: 0.65, minSignal: 0 };
    vi.mocked(pipeline.llm.decide).mockClear();
    const { posts } = ab.selectionContext(selectionId, thresholds);
    const made = startSelectionJob(selectionId, { ...readSource(selectionId)!.start.settings, ...thresholds });
    if (!made.ok) throw new Error(made.error);
    await waitForRun(pipeline.db, made.runId);
    expect(posts.map((p) => p.id)).toEqual(pipeline.db.listPosts(made.selectionId, { stage: 'jev' }).map((p) => p.id));
    expect(posts.map((p) => p.id)).toEqual(all.slice(3).map((p) => p.id));
    expect(pipeline.llm.decide).not.toHaveBeenCalled();
  });

  it('refuses thresholds that let in what was dropped', () => {
    expect(() => ab.selectionContext(selectionId, { relevanceThreshold: 0, minSignal: 0 })).toThrow('stricter');
  });
});
