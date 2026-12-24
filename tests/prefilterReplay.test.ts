import { beforeAll, describe, expect, it } from 'vitest';
import { channel, defaultWorld, loadPipeline, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';

/**
 * The oracle of #91: the prefilter run over a stored collection in the order of reading, with the
 * rules of its walk, gives every post the verdict and the reason that the walk stored.
 */

const long = (subject: string) => `The harbour authority decided on Tuesday that ${subject} will change from the first of March.`;
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta'), gamma: channel('3', 'gamma', 'Gamma') },
  similar: { alpha: [], beta: [], gamma: [] },
  posts: {
    alpha: [
      // The original is read after its copy, and the copy has more views: it is the one that stays.
      { text: long('the tariff of the eastern quay'), views: 100 },
      { text: long('the tariff of the eastern quay'), views: 900 },
      // Equal views and dates fall back to the order of reading.
      { text: long('the dredging plan of the basin'), views: 300 },
      { text: 'ok', views: 10 },
    ],
    beta: [
      { text: long('the tariff of the eastern quay'), views: 5000 },
      { text: `${long('the dredging plan of the basin')} Today.`, views: 40 },
      { text: 'https://example.org/a', views: 40 },
      { text: 'Подпишись на канал и участвуй в розыгрыше призов уже сегодня вечером!', views: 40 },
    ],
    gamma: [{ text: long('the ferry timetable for the islands'), views: 10 }],
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];

beforeAll(async () => {
  ({ db, startRun } = await loadPipeline());
});

describe('the prefilter over a stored collection', () => {
  it.each([
    ['a bubble of copies, ties and drops', world, 9],
    ['the golden bubble', defaultWorld, 13],
  ])('gives every post the verdict and reason of its walk: %s', async (_, served, count) => {
    const { prefilterStored } = await import('../src/server/selections/prefiltering.js');
    const { prefilterRules } = await import('../src/server/pipeline/prefilter.js');
    const { getConfig } = await import('../src/server/config.js');
    setWorld(served);
    const project = db.createProject({
      name: 'Harbours',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
      seeds: Object.values(served.channels).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
      settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
    });
    const { runId } = await startRun(project.id);
    await waitForRun(db, runId);
    const selectionId = db.selectionOfRun(runId);

    const replayed = prefilterStored(db.collectionOfRun(runId), prefilterRules(getConfig()));

    const stored = db.selectionPostRows(selectionId);
    expect(stored.length).toBe(count);
    if (served === world) expect(new Set(stored.map((r) => r.prefilterReason))).toContain('near_duplicate');
    expect(stored.map((r) => ({ id: r.postId, verdict: replayed.get(r.postId) }))).toEqual(
      stored.map((r) => ({ id: r.postId, verdict: { keep: r.prefilter === 'keep', reason: r.prefilterReason } })),
    );
  });
});
