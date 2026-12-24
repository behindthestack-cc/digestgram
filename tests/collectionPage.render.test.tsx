import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CollectionView } from '../src/client/pages/Collection.js';
import type { CollectionDetail } from '../src/shared/collections.js';
import { recorded, reconstructed, unknown } from '../src/server/snapshot.js';

/** The collection page for a complete, an incomplete and an old, converted collection (#83). */

const topic = { topicStatement: recorded('Life in rock pools'), coverage: recorded(['Crabs', 'Anemones']), filterRules: recorded(['Drop posts about boats']) };

const complete: CollectionDetail = {
  id: 'col_1',
  projectId: 'prj_1',
  projectName: 'Rock pools',
  status: 'finished',
  createdAt: '2026-03-01T10:00:00.000Z',
  runId: 'run_1',
  posts: 120,
  channelCount: 2,
  window: { hours: recorded(168), sinceUnix: recorded(1_772_000_000) },
  selections: [
    {
      id: 'sel_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: 'run_1', costUsd: 0.02,
      stages: { read: 120, droppedByPrefilter: 30, withoutAnswer: 4, droppedByJev: 56, kept: 30 },
      digests: [{ id: 'dig_1', title: 'A week of crabs', createdAt: '2026-03-01T11:00:00.000Z', posts: 20, costUsd: 0.1, runCostUsd: 0.12 }],
    },
  ],
  snapshot: {
    version: 2,
    walkThresholds: { relevanceThreshold: recorded(0.55), minSignal: recorded(0.35) },
    walkTopic: topic,
    seeds: recorded([{ tgId: '-1001', username: 'invented_seed', title: 'Rock pool diary', participants: 1200 }]),
    window: { hours: recorded(168), sinceUnix: recorded(1_772_000_000) },
    walk: { depth: recorded(2), postsPerChannel: recorded(100), maxSimilarPerChannel: recorded(10), maxChannelsTotal: recorded(40) },
    joinCap: recorded(20),
    gate: { expandMinKeptPosts: recorded(3), expandMinChannelScore: recorded(0.35), gateSamplePosts: recorded(20) },
  },
  counts: { read: 120, withoutText: 7, selectionId: 'sel_1', droppedByPrefilter: 30, judged: 86 },
  channels: [
    { tgId: '-1001', username: 'invented_seed', title: 'Rock pool diary', about: null, participants: 1200, depth: 0, discoveredVia: null, status: 'expanded', score: 0.8, reason: null, stats: { postsFetched: 100, postsAfterPrefilter: 80, postsAfterJev: 25, meanRelevance: 0.7, meanSignal: 0.6, keptRatio: 0.3 } },
    { tgId: '-1002', username: null, title: 'Harbour talk', about: null, participants: null, depth: 1, discoveredVia: '-1001', status: 'gated_out', score: 0.1, reason: 'score 0.10 below 0.35', stats: { postsFetched: 20, postsAfterPrefilter: 10, postsAfterJev: 5, meanRelevance: 0.2, meanSignal: 0.3, keptRatio: 0.25 } },
  ],
};

const render = (c: CollectionDetail) => renderToStaticMarkup(<CollectionView collection={c} />);

describe('a complete collection', () => {
  const html = render(complete);

  it('shows its walk topic, seeds, window, counts and selections', () => {
    for (const text of ['Life in rock pools', 'Crabs', 'Drop posts about boats', 'Rock pool diary', '7 days', 'Selection made by the run', 'A week of crabs']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('href="#/selection/sel_1"');
    expect(html).toContain('without text');
    expect(html).toContain('score 0.10 below 0.35');
    expect(html).not.toContain('incomplete');
  });

  it('says nothing about reconstructed or unknown values when all were recorded', () => {
    expect(html).not.toContain('reconstructed');
    expect(html).not.toContain('unknown');
  });
});

describe('an incomplete collection', () => {
  it('says so and that it holds what was read', () => {
    const html = render({ ...complete, status: 'incomplete' });
    expect(html).toContain('incomplete');
    expect(html).toContain('what was read until then');
  });
});

describe('an old, converted collection', () => {
  const old: CollectionDetail = {
    ...complete,
    snapshot: {
      ...complete.snapshot!,
      walkTopic: { ...topic, coverage: reconstructed(['Crabs'], 'the project as it is now'), filterRules: unknown },
      joinCap: unknown,
      seeds: unknown,
    },
    counts: { read: 120, withoutText: 0, selectionId: null, droppedByPrefilter: null, judged: null },
    selections: [],
  };
  const html = render(old);

  it('marks a reconstructed value with where it comes from', () => {
    expect(html).toContain('reconstructed from the project as it is now');
  });

  it('says unknown for what nobody knows, and never a number in its place', () => {
    expect(html).toContain('unknown');
    expect(html).toContain('no selection');
  });
});
