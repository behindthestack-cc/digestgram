import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectCollectionsView } from '../src/client/collections/ProjectCollections.js';
import type { CollectionSummary } from '../src/shared/collections.js';
import type { RunSummary } from '../src/shared/types.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';

/** The project page: its collections, their selections and digests, and its runs (#83). */

const run = (id: string, status: RunSummary['status'], posts = 0): RunSummary => {
  const stats = emptyStats();
  stats.funnel.postsFetched = posts;
  return { id, projectId: 'prj_1', projectName: 'Rock pools', status, phase: 'done', stats, error: status === 'failed' ? 'No seeds.' : null, digestId: null, createdAt: '2026-03-01T10:00:00.000Z', collectionId: `col_${id}`, selectionId: `sel_${id}`, analysisId: null, kind: 'walk' };
};

const collection = (id: string, posts: number, status: CollectionSummary['status'] = 'finished'): CollectionSummary => ({
  id, name: null, status, createdAt: '2026-03-01T10:00:00.000Z', runId: id.replace('col_', ''), posts, channelCount: 3,
  window: { hours: recorded(24), sinceUnix: recorded(1) },
  selections: [
    { id: id.replace('col_', 'sel_'), name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: id.replace('col_', ''), costUsd: 0.02,
      stages: { read: posts, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: posts }, digests: [] },
  ],
});

const html = renderToStaticMarkup(
  <ProjectCollectionsView
    runs={[run('a', 'running'), run('b', 'done', 50), run('c', 'failed')]}
    data={{
      collections: [collection('col_b', 50), collection('col_c', 0, 'incomplete')],
      digestsWithoutSelection: [{ id: 'dig_old', title: 'Old news', createdAt: '2025-01-01T00:00:00.000Z', posts: 7, costUsd: null, runCostUsd: 0.5 }],
    }}
  />,
);

describe('the project page', () => {
  it('puts a run that is still going first', () => {
    expect(html.indexOf('#/run/a')).toBeLessThan(html.indexOf('#/collection/col_b'));
  });

  it('lists each collection with its selections, date and window', () => {
    expect(html).toContain('href="#/selection/sel_b"');
    expect(html).toContain('window 1 day');
    expect(html).toContain('50 posts');
  });

  it('keeps a run that read nothing reachable, without a collection of its own', () => {
    expect(html).not.toContain('#/collection/col_c');
    expect(html).toContain('href="#/run/c"');
    expect(html).toContain('href="#/run/b"');
  });

  it('lists a digest without a selection with a note that the selection is not known', () => {
    expect(html).toContain('href="#/digest/dig_old"');
    expect(html).toContain('which selection they came from');
  });
});

describe('a selection made from another one', () => {
  const job: RunSummary = { ...run('j', 'done', 120), kind: 'selection' };
  job.stats.funnel.postsAfterJev = 33;
  const page = renderToStaticMarkup(
    <ProjectCollectionsView runs={[job]} data={{ collections: [collection('col_c', 9, 'incomplete')], digestsWithoutSelection: [] }} />,
  );

  it('is listed as a job, without a walk’s numbers', () => {
    expect(page).toContain('33 of 120 posts kept');
    expect(page).not.toContain('in digest');
    expect(page).not.toContain('0 channels');
  });

  it('is marked when its collection is incomplete', () => {
    expect(page).toContain('from an incomplete collection');
  });
});

describe('a selection with posts without an answer (#88)', () => {
  it('offers to ask again where they are counted', () => {
    const c = collection('col_d', 50);
    c.selections[0]!.stages.withoutAnswer = 6;
    const page = renderToStaticMarkup(<ProjectCollectionsView runs={[]} data={{ collections: [c], digestsWithoutSelection: [] }} />);
    expect(page).toContain('6 without an answer');
    expect(page).toContain('href="#/selection/sel_d/new/ask-again"');
    expect(html).not.toContain('ask-again');
  });
});

describe('a run that is going and has read nothing yet', () => {
  it('is not counted among the walks that read no post', () => {
    const html = renderToStaticMarkup(
      <ProjectCollectionsView runs={[run('a', 'running')]} data={{ collections: [collection('col_a', 0, 'being_made')], digestsWithoutSelection: [] }} />,
    );
    expect(html).toContain('Running now');
    expect(html).not.toContain('read no post');
  });
});

describe('a merged collection with an incomplete part (#162)', () => {
  const merged = (status: CollectionSummary['status']) =>
    renderToStaticMarkup(<ProjectCollectionsView runs={[]} data={{ collections: [{ ...collection('col_m', 9, status), mergedOf: ['north', 'south'] }], digestsWithoutSelection: [] }} />);

  it('says that the merging is finished and a part it was made of wasn’t', () => {
    expect(merged('incomplete')).toContain('The merging is finished, but a part it was made of was incomplete.');
    expect(merged('finished')).not.toContain('incomplete');
  });
});

describe('collections that began with nearly the same channels (#172)', () => {
  const began = (...names: string[]) => names.map((n) => ({ tgId: n, username: n, title: n, participants: 1 }));

  it('are told apart by what they differ in', () => {
    const two = [{ ...collection('col_e', 9), seeds: began('a', 'b', 'c', 'd', 'e') }, { ...collection('col_f', 9), seeds: began('a', 'b', 'c', 'd', 'f') }];
    const page = renderToStaticMarkup(<ProjectCollectionsView runs={[]} data={{ collections: two, digestsWithoutSelection: [] }} />).replace(/<[^>]+>/g, '');
    expect(page).toContain('Seed channels: @e, @a, @b and 2 more');
    expect(page).toContain('Seed channels: @f, @a, @b and 2 more');
  });
});
