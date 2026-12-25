import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeletionDialogBody, DeletionTitle } from '../src/client/deletion/DeletionDialogBody.js';
import { ProjectCollectionsView } from '../src/client/collections/ProjectCollections.js';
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
    otherSelections: 0,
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
    expect(html).toContain('no digest');
  });

  it('says what else is lost with a selection: Jev’s answers, and with the only one any further selection', () => {
    const only = body(deletion({ kind: 'selection', posts: 0 }));
    expect(only).toContain('has to ask Jev again');
    expect(only).toContain('the only selection of its collection');
    expect(body(deletion({ kind: 'selection', posts: 0, otherSelections: 2 }))).not.toContain('the only selection');
  });

  it('counts what was made from it and stays, with one sentence each', () => {
    const made = (kind: 'selection' | 'analysis', id: string) => ({ kind, id, name: id });
    const merged = { id: 'col_9', names: ['Spring', 'Summer'] };
    const one = body(deletion({ builtOn: [made('selection', 'sel_9')], mergedInto: [merged], refreshes: 1, tookOver: 1 }));
    expect(one).toContain('1 selection was made from it. It stays, and will say that it was deleted:');
    expect(one).toContain('1 merged collection was made from it. It stays whole, and will say that it was deleted:');
    expect(one).toContain('1 refresh of it stays, and its line goes on. It keeps this one’s name and says that it was deleted.');
    expect(one).toContain('1 analysis took findings over from its questions. It keeps them, with their quotes.');
    const more = body(deletion({ builtOn: [made('selection', 'sel_9'), made('analysis', 'a'), made('analysis', 'b')], mergedInto: [merged, { ...merged, id: 'col_8' }], refreshes: 2, tookOver: 2 }));
    expect(more).toContain('1 selection and 2 questions were made from it. They stay, and will say that it was deleted:');
    expect(more).toContain('2 merged collections were made from it. They stay whole');
    expect(more).toContain('2 refreshes of it stay, and their line goes on. They keep this one’s name and say that it was deleted.');
    expect(more).toContain('2 analyses took findings over from its questions. They keep them, with their quotes.');
    const none = body(deletion());
    expect(none).not.toMatch(/refresh|took findings|made from it/);
  });

  it('says which written answers to what changed go, and which stay without their earlier analysis', () => {
    const one = body(deletion({ changeAnswers: 1, comparedWith: 1 }));
    expect(one).toContain('1 written answer to what changed is deleted too.');
    expect(one).toContain('1 written answer to what changed was compared with its questions. It stays, and says that the earlier one was deleted.');
    const more = body(deletion({ kind: 'analysis', selections: [], digests: [], changeAnswers: 2, comparedWith: 2 }));
    expect(more).toContain('2 written answers to what changed are deleted too.');
    expect(more).toContain('2 written answers to what changed were compared with it. They stay, and say that the earlier one was deleted.');
    expect(body(deletion())).not.toContain('what changed');
  });

  it('says the same of a question and of a selection that a refresh continued', () => {
    const question = body(deletion({ kind: 'analysis', selections: [], digests: [], refreshes: 1, tookOver: 1 }));
    expect(question).toContain('1 refresh of it stays in its line.');
    expect(question).toContain('1 analysis took findings over from it. It keeps them, with their quotes.');
    expect(body(deletion({ kind: 'selection', refreshes: 2 }))).toContain('2 refreshes of it stay in their line.');
  });

  it('counts one post as one', () => {
    expect(body(deletion({ posts: 1 }))).toContain('1 post and');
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
  it('names what was deleted, so that a collection that is still there isn’t taken for gone', () => {
    expect(deletedLabel(run({ selectionId: null, deleted: ['selection'] }))).toBe('selection deleted');
    expect(deletedLabel(run({ selectionId: null, deleted: ['selection', 'digest'] }))).toBe('selection and digest deleted');
    expect(deletedLabel(run({ collectionId: null, selectionId: null, deleted: ['collection', 'selection', 'digest'] }))).toBe('collection, selection and digest deleted');
  });

  it('speaks of a deleted result only where the job had made it', () => {
    expect(deletedLabel(run({ kind: 'digest', digestId: null, selectionId: null, deleted: ['selection'] }))).toBeNull();
    expect(deletedLabel(run({ kind: 'digest', selectionId: null, deleted: ['selection', 'digest'] }))).toBe('digest deleted');
    expect(deletedLabel(run({ deleted: ['digest'] }))).toBe('digest deleted');
    expect(deletedLabel(run({ kind: 'selection', digestId: null, selectionId: null, deleted: ['selection'] }))).toBe('selection deleted');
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

describe('a project whose collections were all deleted', () => {
  const project = (runs: RunSummary[]) =>
    renderToStaticMarkup(<ProjectCollectionsView runs={runs} data={{ collections: [], digestsWithoutSelection: [] }} />);

  it('says that, and not that there was none yet', () => {
    expect(project([])).toContain('No collections yet');
    const html = project([run({ collectionId: null, selectionId: null, deleted: ['collection', 'selection'] })]);
    expect(html).not.toContain('No collections yet');
    expect(html).toContain('The collections of this project were deleted');
  });
});

describe('the name of a collection', () => {
  it('is the given one, or else its date and window', () => {
    const window = { hours: recorded(24), sinceUnix: recorded(1) };
    expect(collectionName({ name: 'Tide pools', createdAt: at, window })).toBe('Tide pools');
    expect(collectionName({ name: null, createdAt: at, window })).toContain('window 1 day');
  });
});

describe('the dialog for a project (#93)', () => {
  const html = renderToStaticMarkup(
    <DeletionDialogBody
      deletion={{
        token: 't',
        inUse: null,
        list: {
          kind: 'project', id: 'prj_1', name: 'Rock pools', collections: 2, posts: 5_496, otherSelections: 0,
          selections: [{ id: 'sel_1', name: 'Crabs only', runId: null, createdAt: '2026-03-01T10:00:00.000Z' }],
          digests: [{ id: 'dig_1', title: 'A week of crabs' }],
          runs: [{ id: 'run_1', kind: 'walk', createdAt: '2026-03-01T10:00:00.000Z' }],
        },
      }}
    />,
  );

  it('says that collections, selections, digests and runs all go', () => {
    for (const text of ['2 collections', '5,496 posts', 'Crabs only', 'A week of crabs', '1 run', 'can&#x27;t be undone']) expect(html).toContain(text);
    expect(html).not.toContain('stays');
  });

  it('names no empty collections, posts and runs for a project that has none', () => {
    const list = { kind: 'project' as const, id: 'prj_1', name: 'Rock pools', collections: 0, posts: 0, otherSelections: 0, selections: [], digests: [], runs: [] };
    const empty = body({ token: 't', inUse: null, list });
    expect(empty).toContain('It has no collection');
    expect(empty).toContain('can&#x27;t be undone');
    expect(empty).not.toMatch(/\b0 /);
  });
});

describe('a long question in the dialog (#132)', () => {
  const long = `Who speaks about the harbour wall ${'and then some more words '.repeat(60)}?`;

  it('is shortened in the heading and in the list of what goes, so that the rest stays in sight', () => {
    const page = body(deletion({ kind: 'selection', analyses: [{ id: 'ana_1', question: long, findings: 3 }] }));
    expect(page).not.toContain(long.slice(0, 200));
    expect(page).toContain('Who speaks about the harbour wall');
    expect(renderToStaticMarkup(<DeletionTitle word="question" name={long} />)).not.toContain(long.slice(0, 200));
    expect(renderToStaticMarkup(<DeletionTitle word="question" name={long} />)).toContain('…</bdi>?');
  });

  it('keeps a short name whole', () => {
    expect(renderToStaticMarkup(<DeletionTitle word="project" name="Harbour" />)).toContain('Delete this project: <bdi>Harbour</bdi>?');
  });
});
