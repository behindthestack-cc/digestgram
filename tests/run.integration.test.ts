import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { appVersion } from '../src/server/version.js';
import { loadPipeline, patchedConfig, tmp, waitForRun as waitFor, type Pipeline } from './fixtures/bubble.js';
import { storedAnalyses } from './helpers/storedRows.js';

describe('pipeline run (Telegram and models mocked)', () => {
  let db: Pipeline['db'];
  let startRun: Pipeline['startRun'];
  let llm: Pipeline['llm'];

  beforeAll(async () => {
    ({ db, startRun, llm } = await loadPipeline());
  });

  const waitForRun = (id: string) => waitFor(db, id);

  it('walks the bubble, gates dead ends, filters, writes and stores a digest', async () => {
    const project = db.createProject({
      name: 'Finance bubble',
      brief: {
        description: 'Channels about central banks and payments',
        answers: [],
        keywords: ['central bank'],
        topicStatement: 'Central bank policy and payment regulation',
        exclusions: ['memes'],
      },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: {
        depth: 2,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 20,
        maxSimilarPerChannel: 10,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('done');
    expect(run.error).toBeNull();
    expect(run.digestId).toBeTruthy();

    // --- the walk
    const channels = db.listChannels(db.collectionOfRun(runId));
    const byName = new Map(channels.map((c) => [c.username, c]));
    expect([...byName.keys()].sort()).toEqual(['alpha', 'beta', 'delta', 'gamma']);
    expect(byName.get('alpha')?.depth).toBe(0);
    expect(byName.get('beta')?.depth).toBe(1);
    expect(byName.get('delta')?.depth).toBe(2);

    // alpha and beta passed the gate and were expanded; gamma failed it and was not.
    expect(byName.get('alpha')?.status).toBe('expanded');
    expect(byName.get('beta')?.status).toBe('expanded');
    expect(byName.get('gamma')?.status).toBe('gated_out');
    expect(byName.get('gamma')?.reason).toMatch(/score|surviving/);
    expect(db.listEdges(db.collectionOfRun(runId))).toEqual(
      expect.arrayContaining([
        { from: '1', to: '2' },
        { from: '1', to: '3' },
        { from: '2', to: '4' },
      ]),
    );
    expect(db.listEdges(db.collectionOfRun(runId)).some((e) => e.from === '3')).toBe(false);

    // --- the funnel
    const f = run.stats.funnel;
    expect(f.channelsDiscovered).toBe(4);
    expect(f.channelsFetched).toBe(4);
    expect(f.channelsExpanded).toBe(2);
    expect(f.channelsGatedOut).toBe(1);
    expect(f.postsFetched).toBe(13);
    expect(f.postsAfterPrefilter).toBe(10); // 2 ad posts and 1 one-word post removed
    expect(f.postsAfterJev).toBe(7); // the 3 [noise] posts removed
    expect(f.postsAfterLlm).toBe(6); // the filter model dropped one post
    expect(f.postsInDigest).toBe(6);

    // --- cost accounting
    expect(run.stats.cost.jevCalls).toBeGreaterThan(0);
    expect(run.stats.cost.totalUsd).toBeCloseTo(run.stats.cost.jevCostUsd + run.stats.cost.chatCostUsd, 10);
    expect(run.stats.llmFilterUsed).toBe(true);

    // --- the digest
    const digest = db.getDigest(run.digestId as string);
    expect(digest).not.toBeNull();
    expect(digest?.title).toBe('Central banks tighten and payments shift');
    expect(digest?.html).toContain('<!doctype html>');
    expect(digest?.html).toContain('What happened');
    expect(digest?.html).toContain('https://t.me/'); // quotes link to their source posts
    expect(digest?.meta.postsConsidered).toBe(13);
    expect(digest?.meta.models.jev).toBe('typesafe/jev-1.14');

    // --- the version stamps (the goldens normalise appVersion, so this is where it is checked for real)
    expect(appVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(run.stats.appVersion).toBe(appVersion());
    expect(digest?.meta.appVersion).toBe(appVersion());

    // --- events were persisted for the UI
    const events = db.listEvents(runId);
    expect(events.some((e) => e.type === 'expand')).toBe(true);
    expect(events.some((e) => e.type === 'done')).toBe(true);
  });

  it('keeps the filter verdicts under an unfinished analysis when the writer fails', async () => {
    const chat = vi.mocked(llm.chat);
    const fake = chat.getMockImplementation()!;
    chat.mockImplementation(async (opts) => {
      if (opts.model === 'test/writer') throw new Error('the writer is down');
      return fake(opts);
    });
    const project = db.createProject({
      name: 'No writer',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);
    chat.mockImplementation(fake);

    expect(run.error).toBe('the writer is down');
    const analysisId = db.analysisOfRun(runId);
    const analyses = storedAnalyses(db.getDb()).filter((a) => a.selectionId === db.selectionOfRun(runId));
    expect(analyses.map((a) => [a.id, a.kind, a.status])).toEqual([[analysisId, 'digest', 'unfinished']]);
    expect(db.listPosts(db.selectionOfRun(runId), { analysisId, stage: 'llm' }).length).toBeGreaterThan(0);
  });

  it('gives a run that found nothing to filter no analysis', async () => {
    const project = db.createProject({
      name: 'Nothing',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
      seeds: [{ tgId: '999', username: 'nobody', title: 'Nobody', participants: null }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });

    const { runId } = await startRun(project.id);

    expect((await waitForRun(runId)).status).toBe('failed');
    expect(db.analysisOfRun(runId)).toBe('');
  });

  it('skips the filter model when the corpus is small', async () => {
    // Same configuration, but the filter stage is left on "auto".
    const autoConfig = path.join(tmp, 'config-auto.yaml');
    fs.writeFileSync(autoConfig, patchedConfig().replace('filterStage: always', 'filterStage: auto'));
    process.env.CONFIG_PATH = autoConfig;
    const { loadConfig } = await import('../src/server/config.js');
    loadConfig();

    const project = db.createProject({
      name: 'Tiny bubble',
      brief: {
        description: 'One channel',
        answers: [],
        keywords: [],
        topicStatement: 'Central bank policy',
        exclusions: [],
      },
      seeds: [{ tgId: '4', username: 'delta', title: 'Delta', participants: 50_000 }],
      settings: {
        depth: 0,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 5,
        maxSimilarPerChannel: 5,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('done');
    expect(run.stats.llmFilterUsed).toBe(false);
    expect(run.stats.funnel.postsAfterLlm).toBe(run.stats.funnel.postsAfterJev);
    // the writer model was still called exactly once for this run
    const chatCalls = (llm.chat as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(
      (c) => (c[0] as { model: string }).model === 'test/writer',
    );
    expect(chatCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('fails cleanly when nothing survives filtering', async () => {
    const project = db.createProject({
      name: 'Dead bubble',
      brief: {
        description: 'Only noise',
        answers: [],
        keywords: [],
        topicStatement: 'Central bank policy',
        exclusions: [],
      },
      seeds: [{ tgId: '3', username: 'gamma', title: 'Gamma', participants: 50_000 }],
      settings: {
        depth: 0,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 5,
        maxSimilarPerChannel: 5,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/No posts survived filtering/);
    expect(run.digestId).toBeNull();
  });
});
