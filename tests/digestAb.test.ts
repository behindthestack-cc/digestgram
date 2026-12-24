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
  it('writes both from the same posts, the asked number of times, and reports them side by side', async () => {
    vi.mocked(pipeline.llm.chat).mockClear();
    const result = await ab.compareDigests(selectionId, { times: 2, limitUsd: 1 });
    expect(result.digests.map((d) => `${d.way} ${d.round}`)).toEqual(['old 1', 'new 1', 'old 2', 'new 2']);
    for (const d of result.digests) {
      // A small corpus, so 0.5.0 writes without its filter model; the readers read all of it.
      expect(d).toMatchObject({ error: null, deadLinks: 0, postsRead: d.way === 'old' ? 0 : 7, postsGiven: 7 });
      expect(d.costUsd).toBeGreaterThan(0);
      expect(d.words).toBeGreaterThan(0);
    }
    expect(result.stopped).toBeNull();
    const report = ab.renderDigestAb(result);
    for (const text of ['old 1', 'new 2', 'Spelling errors', 'Links that lead nowhere', 'Posts cited', 'Cost']) expect(report).toContain(text);
    // The database is left as it was: no new digest, run or analysis.
    expect(pipeline.db.listRuns()).toHaveLength(1);
  });

  it('stops at the limit and says so', async () => {
    const result = await ab.compareDigests(selectionId, { times: 3, limitUsd: 0.0001 });
    expect(result.digests.length).toBeLessThan(6);
    expect(result.stopped).toContain('limit');
  });

  it('counts with the dearest digest so far, so that one that costs more than the estimate doesn’t carry the next past the limit', async () => {
    const one = await ab.compareDigests(selectionId, { times: 1, limitUsd: 1 });
    // Room for a round and a half; an estimate far too low would let a fourth digest begin.
    const limitUsd = one.totalUsd * 1.75;
    const result = await ab.compareDigests(selectionId, { times: 3, limitUsd, estimate: { old: 0, new: 0 } });
    expect(result.totalUsd).toBeLessThanOrEqual(limitUsd);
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
});
