import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CollectionView } from '../src/client/pages/Collection.js';
import type { CollectionDetail } from '../src/shared/collections.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import { recorded, reconstructed, selectionV2, unknown, type SelectionSnapshot } from '../src/server/snapshot.js';

/** The collection page for a complete, an incomplete and an old, converted collection (#83). */

const topic = { topicStatement: recorded('Life in rock pools'), coverage: recorded(['Crabs', 'Anemones']), filterRules: recorded(['Drop posts about boats']) };

const complete: CollectionDetail = {
  id: 'col_1',
  projectId: 'prj_1',
  projectName: 'Rock pools',
  name: null, status: 'finished',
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

describe('the numbers of a collection', () => {
  const html = render({ ...complete, channels: [...complete.channels, { ...complete.channels[1]!, tgId: '-1003', title: 'Never opened', status: 'queued', score: null, reason: null }] });

  it('say what a channel passed: the walk\'s thresholds, not those of a selection', () => {
    expect(html).toContain('100 read, 25 passed the walk&#x27;s thresholds');
  });

  it('say that a channel was not read, instead of a 0', () => {
    expect(html).toContain('not read');
  });

  it('name the posts without an answer, so that they add up to the posts read', () => {
    expect(html).toContain('4 more got no answer');
  });
});

describe('the posts that passed the walk’s thresholds in a channel', () => {
  const unjudged = { ...complete.channels[1]!, tgId: '-1009', title: 'Unjudged', status: 'fetched' as const, score: null, reason: null,
    stats: { ...complete.channels[1]!.stats, postsFetched: 13, postsAfterPrefilter: 11, postsAfterJev: 0 } };

  it.each([
    ['was judged and kept nothing', 'incomplete', { score: 0 }, '13 read, 0 passed the walk&#x27;s thresholds'],
    ['was never judged by a walk that ended', 'incomplete', {}, '13 read; how many passed the walk&#x27;s thresholds wasn&#x27;t counted'],
    ['is not judged yet', 'being_made', {}, '13 read; how many passed the walk&#x27;s thresholds isn&#x27;t counted yet'],
    ['had nothing left after the prefilter', 'incomplete', { stats: { ...unjudged.stats, postsAfterPrefilter: 0 } }, '13 read, 0 passed the walk&#x27;s thresholds'],
    ['is of a walk that is done', 'finished', {}, '13 read, 0 passed the walk&#x27;s thresholds'],
    ['was not read', 'incomplete', { status: 'queued' as const }, '>not read<'],
  ] as const)('says, where it %s', (_case, status, over, words) => {
    expect(render({ ...complete, status, channels: [{ ...unjudged, ...over }] })).toContain(words);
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

describe('the page of a selection', () => {
  const allUnknown = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, unknown]));
  const snapshot = (jevOn: boolean): SelectionSnapshot =>
    selectionV2.parse({
      version: 2, criteria: topic, thresholds: { relevanceThreshold: recorded(0.55), minSignal: recorded(0.35) }, wording: recorded(1), dropKinds: recorded(['promotion']), startedFrom: recorded(null),
      prefilter: allUnknown(Object.keys(selectionV2.shape.prefilter.shape)),
      jev: { ...allUnknown(Object.keys(selectionV2.shape.jev.shape)), enabled: recorded(jevOn) },
    });
  const page = (patch: Partial<SelectionDetail>, jevOn = true) =>
    renderToStaticMarkup(
      <SelectionView
        selection={{
          ...complete.selections[0]!, projectId: 'prj_1', projectName: 'Rock pools', snapshot: snapshot(jevOn), madeFromDeleted: false,
          collection: { id: 'col_1', name: null, status: 'finished', createdAt: complete.createdAt, window: complete.window }, ...patch,
        }}
      />,
    );

  it('counts the posts without an answer once it is made', () => {
    expect(page({ status: 'incomplete', brokeOff: false })).toContain('4 posts have no answer.');
    expect(page({})).not.toContain('being made');
  });

  it('says while it is being made that such posts may still be waiting', () => {
    const html = page({ status: 'being_made' });
    expect(html).toContain('This selection is still being made');
    expect(html).not.toContain('no answer.');
  });

  it('says when Jev was off, since nothing was judged then', () => {
    expect(page({}, false)).toContain('Jev was off');
    expect(page({})).not.toContain('Jev was off');
    // An old run without a digest didn't record it; its verdicts tell.
    const old = snapshot(true);
    old.jev.enabled = reconstructed(false, 'its verdicts');
    expect(page({ snapshot: old })).toContain('Jev was off');
  });
});

describe('the order of a collection’s page (#93)', () => {
  const html = render({ ...complete, status: 'incomplete' });

  it('is title, notice, counts, selections, posts, then channels and what the walk asked for', () => {
    const at = ['incomplete', 'This collection is incomplete', 'Posts read', '>Selections<', 'All posts', 'Channels by depth', 'What the walk asked for', 'Delete collection'].map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});
