import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import { CollectionView } from '../src/client/pages/Collection.js';
import { deletedLabel, RunResults } from '../src/client/runs/RunResults.js';
import { collectionName } from '../src/client/names.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';
import type { Deletion } from '../src/shared/deletion.js';
import type { RunSummary } from '../src/shared/types.js';

/** What the dialog asks with, and what a run says about deleted results (#90). */

const at = '2026-03-01T10:00:00.000Z';
const deletion = (over: Partial<Deletion['list']> = {}, inUse: Deletion['inUse'] = null): Deletion => ({
  token: 't',
  inUse,
  list: {
    kind: 'collection',
    id: 'col_1',
    name: 'Tide pools',
    selections: [
      { id: 'sel_1', name: null, runId: 'run_1', createdAt: at },
      { id: 'sel_2', name: 'Crabs only', runId: 'run_2', createdAt: at },
    ],
    digests: [{ id: 'dig_1', title: 'A week of crabs' }],
    posts: 1234,
    runs: [{ id: 'run_1', kind: 'walk', createdAt: at }],
    ...over,
  },
});
const body = (d: Deletion) => renderToStaticMarkup(<DeletionDialogBody deletion={d} />);

describe('the dialog', () => {
  it('lists the selections by name, the digests by title, the posts and the runs that stay', () => {
    const html = body(deletion());
    expect(html).toContain('Selection made by the run');
    expect(html).toContain('Crabs only');
    expect(html).toContain('A week of crabs');
    expect(html).toContain('1,234 posts');
    expect(html).toContain('1 run stays');
  });

  it('says for a selection that its posts stay', () => {
    const html = body(deletion({ kind: 'selection', posts: 0, digests: [] }));
    expect(html).toContain('posts stay');
    expect(html).toContain('No digest');
  });

  it('names the job that is using it and links to it', () => {
    const html = body(deletion({}, { runId: 'run_9', kind: 'digest' }));
    expect(html).toContain('A job that writes a digest is using it');
    expect(html).toContain('href="#/run/run_9"');
  });
});

const run = (over: Partial<RunSummary>): RunSummary => ({
  id: 'run_1', projectId: 'prj_1', projectName: 'P', status: 'done', phase: 'done', stats: emptyStats(), error: null, digestId: 'dig_1',
  createdAt: at, collectionId: 'col_1', selectionId: 'sel_1', analysisId: null, kind: 'walk', deleted: [], ...over,
});
const results = (over: Partial<RunSummary>) => renderToStaticMarkup(<RunResults run={run(over)} />);

describe('the links of a run to what it made', () => {
  it('link to all of it while it is there', () => {
    const html = results({});
    for (const href of ['#/collection/col_1', '#/selection/sel_1', '#/digest/dig_1']) expect(html).toContain(`href="${href}"`);
  });

  it('say what was deleted instead of linking to it', () => {
    const html = results({ collectionId: null, selectionId: null, deleted: ['collection', 'selection', 'digest'] });
    expect(html).not.toContain('href=');
    expect(html).toContain('Its collection, selection and digest were deleted');
  });

  it('say nothing of a digest that was never written', () => {
    const html = results({ digestId: null, selectionId: null, deleted: ['selection'] });
    expect(html).toContain('Its selection was deleted');
    expect(html).not.toContain('digest');
  });

  it('tell what a job read from what it made', () => {
    const html = results({ kind: 'digest', status: 'cancelled', digestId: null, selectionId: null, deleted: ['selection'] });
    expect(html).toContain('The selection it read was deleted');
    expect(html).not.toContain('Its selection');
  });
});

describe('the label of a run in the list', () => {
  it('speaks of a deleted result only where the job had made it', () => {
    expect(deletedLabel(run({ kind: 'digest', digestId: null, selectionId: null, deleted: ['selection'] }))).toBeNull();
    expect(deletedLabel(run({ kind: 'digest', selectionId: null, deleted: ['selection', 'digest'] }))).toBe('digest deleted');
    expect(deletedLabel(run({ deleted: ['digest'] }))).toBe('digest deleted');
    expect(deletedLabel(run({ kind: 'selection', digestId: null, selectionId: null, deleted: ['selection'] }))).toBe('result deleted');
  });
});

describe('a collection whose walk selection was deleted', () => {
  it('says that, and not that it has no selection', () => {
    const html = renderToStaticMarkup(
      <CollectionView
        collection={{
          id: 'col_1', name: null, projectId: 'prj_1', projectName: 'P', status: 'finished', createdAt: at, runId: 'run_1', posts: 3, channelCount: 0,
          window: null, snapshot: null, channels: [],
          counts: { read: 3, withoutText: 0, selectionId: null, droppedByPrefilter: null, judged: null },
          selections: [{ id: 'sel_2', name: 'Crabs only', status: 'finished', createdAt: at, runId: 'run_2', costUsd: 0, digests: [], stages: { read: 3, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: 3 } }],
        }}
      />,
    );
    expect(html).not.toContain('There is no selection');
    expect(html).toContain('walk’s own selection was deleted');
  });
});

describe('the name of a collection', () => {
  it('is the given one, or else its date and window', () => {
    const window = { hours: recorded(24), sinceUnix: recorded(1) };
    expect(collectionName({ name: 'Tide pools', createdAt: at, window })).toBe('Tide pools');
    expect(collectionName({ name: null, createdAt: at, window })).toContain('window 1 day');
  });
});
