import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SelectionView } from '../src/client/pages/Selection.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import { recorded } from '../src/server/snapshot.js';

/** What a person sees first on a selection, and how loudly it says what is missing (#93). */

const selection = (patch: Partial<SelectionDetail> = {}, stages: Partial<SelectionDetail['stages']> = {}): SelectionDetail => ({
  id: 'sel_1', name: null, status: 'finished', brokeOff: false, createdAt: '2026-03-01T10:00:00.000Z', runId: 'run_1', costUsd: 0.02,
  stages: { read: 8_239, droppedByPrefilter: 2_743, withoutAnswer: 0, droppedByJev: 4_481, kept: 1_015, ...stages },
  digests: [], projectId: 'prj_1', projectName: 'Rock pools', snapshot: null, madeFromDeleted: false,
  collection: { id: 'col_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', window: { hours: recorded(168), sinceUnix: recorded(1) } },
  ...patch,
});

const page = (s: SelectionDetail) => renderToStaticMarkup(<SelectionView selection={s} />);
/** Where each text stands on the page, which must hold all of them. */
const order = (html: string, texts: string[]) => {
  const at = texts.map((t) => html.indexOf(t));
  expect(at.filter((i) => i < 0), `missing among ${texts.join(' | ')}`).toEqual([]);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};

const digest = { id: 'dig_1', title: 'A week of crabs', createdAt: '2026-03-01T11:00:00.000Z', posts: 20, costUsd: 0.1, runCostUsd: 0.12 };

describe('the order of a selection’s page', () => {
  const html = page(selection({ digests: [digest], status: 'incomplete' }, { withoutAnswer: 24, kept: 991 }));

  it('is title and buttons, the notice, the counts, the posts, then the digests and the criteria', () => {
    order(html, ['Selection made by the run', 'New selection', 'Write digest', 'Ask again', 'Posts read', 'Posts and verdicts', 'A week of crabs', 'Criteria', 'Delete selection']);
  });
});

describe('the walk topic’s own selection', () => {
  const kept = { kept: 6_000, droppedByJev: 0, droppedByPrefilter: 2_239 };

  it('is broad on purpose, so keeping almost everything is nothing to warn of', () => {
    expect(page(selection({}, kept))).toContain('Almost everything is kept');
    expect(page(selection({ ofWalkTopic: true }, kept))).not.toContain('Almost everything is kept');
  });
});

describe('the two buttons', () => {
  const primary = (html: string, label: string) => new RegExp(`bg-accent[^>]*>(?:<svg.*?</svg>)?${label}<`).test(html);

  it('make writing a digest the first choice only while there is none', () => {
    expect(primary(page(selection()), 'Write digest')).toBe(true);
    expect(primary(page(selection()), 'New selection')).toBe(false);
    expect(primary(page(selection({ digests: [digest] })), 'Write digest')).toBe(false);
    expect(primary(page(selection({ digests: [digest] })), 'New selection')).toBe(true);
  });

  it('don’t put a digest first that would end without one, and say once that nothing was kept', () => {
    const html = page(selection({}, { kept: 0, droppedByJev: 5_496 }));
    expect(primary(html, 'Write digest')).toBe(false);
    expect(primary(html, 'New selection')).toBe(true);
    expect(html).toContain('Almost nothing is kept');
    expect(html).not.toContain('This selection kept no post');
  });
});

describe('a few posts without an answer after a filtering that ran to its end', () => {
  const html = page(selection({ status: 'incomplete' }, { withoutAnswer: 24, kept: 991 }));

  it('says so once, quietly, with the way to ask again', () => {
    expect(html.replace(/<[^>]+>/g, '')).toContain('24 posts have no answer. They are not drops. Ask again');
    expect(html).not.toContain('24 without an answer');
    expect(html).not.toContain('incomplete');
    expect(html).not.toContain('Many posts without an answer');
    expect(html.match(/#\/selection\/sel_1\/new\/ask-again/g)).toHaveLength(1);
  });
});

describe('a filtering that broke off, or that lost many posts', () => {
  it('is called incomplete, with a box', () => {
    const broke = page(selection({ status: 'incomplete', brokeOff: true }, { withoutAnswer: 24, kept: 991 }));
    expect(broke).toContain('incomplete');
    expect(broke).toContain('This selection is incomplete');
    const many = page(selection({ status: 'incomplete' }, { withoutAnswer: 1_000, kept: 100 }));
    expect(many).toContain('Many posts without an answer');
    expect(many).toContain('href="#/selection/sel_1/new/ask-again"');
    expect(many).toContain('aria-label="Close this warning"');
  });
});

describe('a selection that keeps almost nothing', () => {
  it('is warned about, with a button that opens the form filled in', () => {
    const html = page(selection({}, { kept: 3, droppedByJev: 5_493 }));
    expect(html).toContain('Almost nothing is kept');
    expect(html).toContain('href="#/selection/sel_1/new/looser"');
    expect(html).not.toContain('disabled=""');
  });
});

describe('what a selection asked differently from the one it was made from', () => {
  it('is listed in full on its page', () => {
    const html = page(selection({
      changed: [
        { key: 'criteria.topicStatement', status: 'different', first: recorded('Rock pools'), second: recorded('Salt marshes') },
        { key: 'thresholds.relevanceThreshold', status: 'different', first: recorded(0.55), second: recorded(0.65) },
      ],
    }));
    for (const text of ['Changed from the one it was made from', 'Topic', 'Salt marshes', 'Rock pools', 'Relevance threshold', '0.65', '0.55']) expect(html).toContain(text);
  });
});

describe('the posts of a selection that nothing filtered', () => {
  it('are not said to be a filter’s: a group of a comparison says whether each was in the group', () => {
    const read = { id: 'col_0', name: 'Before', readAt: '2026-03-01T10:00:00.000Z' };
    const html = page(selection({ fromChanges: { kind: 'changes', earlier: read, later: { ...read, id: 'col_1' }, group: 'edited', posts: 1, deleted: { earlier: false, later: false } } }));
    expect(html).toContain('whether it was in the group');
    expect(html).not.toContain('A filter can miss relevant posts');
  });
});
