import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { channel, good, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';

/**
 * A run whose selection has lower thresholds than its walk (#82). The walk goes where it went
 * before; the selection, and what is counted of it, keeps more.
 */

/** A post marked [rel=0.4] lies between the selection's threshold (0.3) and the walk's (0.55). */
const post = (text: string) => ({ text, views: 1000 });

const world: World = {
  channels: {
    alpha: channel('1', 'alpha', 'Alpha'),
    beta: channel('2', 'beta', 'Beta'),
    gamma: channel('3', 'gamma', 'Gamma'),
  },
  similar: { alpha: ['beta'], beta: ['gamma'], gamma: [] },
  posts: {
    alpha: [post(good(1, 'interest rates')), post(good(2, 'bank liquidity')), post('Treasury sold ten-year bonds at a yield above what analysts had forecast. [rel=0.4]')],
    // Nothing of beta reaches the walk's threshold, so beta must not be expanded.
    beta: [
      post('Insurers must hold larger reserves against longevity risk, supervisors said. [rel=0.4]'),
      post('Ferry operators on the northern lakes will switch to winter timetables two weeks early. [rel=0.4]'),
    ],
    gamma: [post(good(6, 'card fees'))],
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
});

async function run(selection: string) {
  const file = path.join(tmp, 'config-selection.yaml');
  fs.writeFileSync(file, patchedConfig([['# selection:\n#   relevanceThreshold: 0.55\n#   minSignal: 0.35', selection]]));
  process.env.CONFIG_PATH = file;
  const { loadConfig } = await import('../src/server/config.js');
  loadConfig();
  setWorld(world);
  const project = db.createProject({
    name: 'Finance',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
  });
  vi.mocked(llm.decide).mockClear();
  const { runId } = await startRun(project.id);
  const result = await waitForRun(db, runId);
  return {
    result,
    requests: vi.mocked(llm.decide).mock.calls.map(([request]) => JSON.stringify(request)),
    channels: db.listChannels(db.collectionOfRun(runId)),
    posts: db.listPosts(db.selectionOfRun(runId)),
    keptEvents: db.listEvents(runId).filter((e) => e.type === 'jev' && e.level === 'success'),
  };
}

const equal = () => run('');
const lower = () => run('selection:\n  relevanceThreshold: 0.3');

describe('a selection with lower thresholds than the walk', () => {
  it('walks into the same channels with the same requests, and keeps more posts', async () => {
    const before = await equal();
    const after = await lower();

    expect(after.requests).toEqual(before.requests);
    expect(after.channels.map((c) => [c.username, c.status, c.score, c.reason, c.stats])).toEqual(
      before.channels.map((c) => [c.username, c.status, c.score, c.reason, c.stats]),
    );
    expect(after.channels.map((c) => c.username)).toEqual(['alpha', 'beta']);
    expect(after.channels.map((c) => c.stats.postsAfterJev)).toEqual([2, 0]);

    expect(before.result.stats.funnel.postsAfterJev).toBe(2);
    expect(after.result.stats.funnel.postsAfterJev).toBe(5);
    expect(after.keptEvents.map((e) => e.message)).toEqual(['Jev kept 3 of 3 posts so far', 'Jev kept 5 of 2 posts so far']);
    expect(after.posts.filter((p) => p.jev?.keep)).toHaveLength(5);
    expect(before.posts.filter((p) => !p.jev?.keep).map((p) => p.jev?.reason)).toEqual(['jev_off_topic', 'jev_off_topic', 'jev_off_topic']);
    expect(after.posts.map((p) => [p.msgId, p.jev?.relevance, p.jev?.signal])).toEqual(
      before.posts.map((p) => [p.msgId, p.jev?.relevance, p.jev?.signal]),
    );
    expect(after.result.stats.cost).toEqual(before.result.stats.cost);
  });

  it('counts posts of a failed request as without an answer, not as dropped', async () => {
    const fake = vi.mocked(llm.decide).getMockImplementation()!;
    vi.mocked(llm.decide).mockImplementationOnce(async () => {
      throw new Error('the request failed on purpose');
    });
    const failed = await lower();
    vi.mocked(llm.decide).mockImplementation(fake);

    expect(failed.keptEvents.map((e) => [e.message, e.data])).toEqual([
      ['Jev kept 0 of 3 posts so far, 3 without an answer', expect.objectContaining({ kept: 0, considered: 3, withoutAnswer: 3 })],
    ]);
    expect(failed.posts.map((p) => p.jev?.reason)).toEqual(['jev_error', 'jev_error', 'jev_error']);
    // Lower thresholds, the advice for posts that were dropped, would not help these.
    expect(failed.result.error).toMatch(/^No posts survived filtering\. 3 post\(s\) are without an answer from Jev/);
    expect(failed.result.error).not.toMatch(/lower the Jev thresholds/);
  });
});
