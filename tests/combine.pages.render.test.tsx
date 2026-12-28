// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { mounted } from './helpers/mounted.js';
import { CombineForm, CombinePage } from '../src/client/combine/CombinePage.js';
import { CombinedCard } from '../src/client/combine/CombinedCard.js';
import { PostRow } from '../src/client/posts/PostRow.js';
import { CombineRun } from '../src/client/combine/CombineRun.js';
import { CollectionView } from '../src/client/pages/Collection.js';
import { CompareView } from '../src/client/pages/Compare.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import { incompleteWarning } from '../src/shared/selectionWarnings.js';
import { SelectionRow } from '../src/client/collections/SelectionRow.js';
import { SideVerdicts } from '../src/client/combine/SideVerdicts.js';
import { formula, holdsSentence, madeName, writerTopic, type Combination, type CombinationView, type CombineOperation } from '../src/shared/combine.js';
import type { CollectionDetail, SelectionDetail } from '../src/shared/collections.js';
import type { Comparison } from '../src/shared/compare.js';
import type { RunSummary } from '../src/shared/types.js';
import type { CombinePreview } from '../src/shared/combinePreview.js';

/** What the pages of combining say (#160). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const side = (id: string, shortName: string) => ({
  id, name: `The ${shortName} selection`, shortName, collection: { id: `col_${id}`, name: `walk ${shortName}` }, kept: 40, unanswered: 0, incomplete: false, commentSets: 0,
});
const preview: CombinePreview = {
  sides: [{ ...side('a', 'fuel'), unanswered: 3, incomplete: true }, { ...side('b', 'ships'), commentSets: 1 }],
  merge: { needed: true, held: false, shortNames: ['north', 'south'], uneven: true, sharedTime: 0.4 },
  sizes: { either: 61, both: 0, first_not_second: 40, only_first: 0, only_second: 0, no_answer: 3, neither: 0 },
  overlap: { onlyFirst: 40, both: 0, onlySecond: 21 },
  unanswered: [3, 0],
  neverInOther: [21, 40],
  unansweredInOther: [2, 0],
  edited: 2,
};

describe('the page where two are combined', () => {
  const page = text(renderToStaticMarkup(<CombineForm preview={preview} />));

  it('says each choice as a sentence with its number and an example, and why one can’t be started', () => {
    for (const words of ['In at least one of them', '61', 'In both', 'This would hold no post', 'Only in “fuel”, not in “ships”', 'To read everything that either filter found']) {
      expect(page).toContain(words);
    }
    expect(page).toContain('Make a selection of 61 posts');
    expect(page).toContain('in the new selection');
  });

  it('says the merge, the uneven time, the unanswered, what one collection never had and what is incomplete', () => {
    for (const words of [
      'merged into a new one first',
      'only 40 %',
      '“fuel” has no answer for 3 posts, which don’t count as kept there. “ships” kept 2 of them.',
      '21 posts that “ships” kept were never in the collection of “fuel”',
      '2 posts have another text',
      '“fuel” is incomplete',
      '1 comment set',
    ]) {
      expect(page).toContain(words);
    }
  });

  it('warns of a far larger side where the posts of both are put together, and not where the result has one origin or both', () => {
    const sides: CombinePreview['sides'] = [{ ...side('a', 'fuel'), kept: 441 }, side('b', 'ships')];
    const form = (sizes: Partial<CombinePreview['sizes']>) => text(renderToStaticMarkup(<CombineForm preview={{ ...preview, sides, sizes: { ...preview.sizes, ...sizes } }} />));
    expect(form({})).toContain('“\u2068fuel\u2069” has 441 posts and “\u2068ships\u2069” 40: more than 10 times as many.');
    // The first way that holds a post is picked.
    expect(form({ either: 0, both: 20 })).not.toContain('times as many');
    expect(form({ either: 0 })).not.toContain('times as many');
  });

  it('offers only the group it was opened with', () => {
    const group = text(renderToStaticMarkup(<CombineForm preview={preview} group="no_answer" />));
    expect(group).toContain('Without an answer in at least one');
    expect(group).not.toContain('In at least one of them');
  });
});

describe('the list of selections to combine with', () => {
  it('names the seed channels only where two collections are called the same (#172)', async () => {
    const began = (...names: string[]) => names.map((n) => ({ tgId: n, username: n, title: n, participants: 1 }));
    const one = (id: string, name: string, seeds: ReturnType<typeof began>) => ({
      id, name, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: null, posts: 9, channelCount: 5, window: null, seeds,
      selections: [{ id: `sel_${id}`, name, status: 'finished', stages: { kept: 3 }, createdAt: '2026-03-01T10:00:00.000Z' }],
    });
    const collections = [one('a', 'March walk', began('a', 'b', 'c', 'd', 'e')), one('b', 'March walk', began('a', 'b', 'c', 'd', 'f')), one('c', 'April walk', began('g'))];
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify(url.includes('/collections') ? { collections, digestsWithoutSelection: [] } : { selection: { id: 'sel_x', projectId: 'prj_1', projectName: 'Harbour', name: 'x', createdAt: '2026-03-01T10:00:00.000Z' } })));
    const page = await mounted(<CombinePage first="sel_x" />);
    expect([...page.box.querySelectorAll('optgroup')].map((g) => g.label)).toEqual([
      'Collection: March walk · Seed channels: \u2068@e\u2069, \u2068@a\u2069, \u2068@b\u2069 and 2 more',
      'Collection: March walk · Seed channels: \u2068@f\u2069, \u2068@a\u2069, \u2068@b\u2069 and 2 more',
      'Collection: April walk',
    ]);
    await page.leave();
    vi.unstubAllGlobals();
  });
});

const record = (id: string, shortName: string, exists: boolean) => ({
  id, name: `The ${shortName} selection`, shortName, collection: { id: 'col_1', name: 'March walk' }, kept: 4, unanswered: 1, neverHad: 2, incomplete: false, exists, commentSets: 0,
  madeBy: {
    kind: 'criteria' as const,
    topicStatement: { origin: 'recorded' as const, recorded: `Posts about ${shortName}.` },
    coverage: { origin: 'recorded' as const, recorded: [] },
    filterRules: { origin: 'recorded' as const, recorded: ['No adverts.'] },
    relevanceThreshold: { origin: 'recorded' as const, recorded: 0.6 },
    minSignal: { origin: 'recorded' as const, recorded: 0.4 },
    jevEnabled: { origin: 'recorded' as const, recorded: true },
    jevModel: { origin: 'recorded' as const, recorded: 'jev' },
  },
});

const fromChanges = {
  kind: 'changes' as const, group: 'new', posts: 2,
  earlier: { id: 'col_1', name: 'March walk', readAt: '2026-03-01T08:00:00.000Z' }, later: { id: 'col_2', name: 'April walk', readAt: '2026-04-01T08:00:00.000Z' },
};

describe('what a combined selection says of itself', () => {
  const c: CombinationView = { operation: 'first_not_second', sides: [record('a', 'fuel', true), record('b', 'ships', false)] };

  it('says what was combined and how, with each side’s numbers and criteria, also of a deleted one', () => {
    const page = text(renderToStaticMarkup(<CombinedCard combination={c} />));
    for (const words of ['“fuel”, but not “ships”', 'doesn’t count as kept', 'It kept 4 posts and has no answer for 1 post', 'Posts about ships.', 'No adverts.', '(deleted)', '0.60']) {
      expect(page).toContain(words);
    }
  });

  it('shows both sides’ verdicts of a post under their short names, and its origins and parts', () => {
    const verdicts = text(
      renderToStaticMarkup(
        <SideVerdicts
          sides={[
            { name: 'fuel', state: 'kept', reason: null, jev: { relevance: 0.9, signal: 0.7 } },
            { name: 'ships', state: 'left_out', reason: 'jev_off_topic', jev: null },
          ]}
        />,
      ),
    );
    expect(verdicts).toMatch(/fuel kept · jev 0\.90\/0\.70 .*ships left out: Off topic/);
    const row = text(
      renderToStaticMarkup(
        <PostRow post={{ channelTitle: 'c', url: 'u', date: 0, text: 'x', views: 0, isForward: false, comments: null as never, reactions: null as never, origins: ['fuel'], parts: ['north'] }} withoutCounts />,
      ),
    );
    expect(row).toContain('from fuel');
    expect(row).toContain('in the collection north');
  });
});

const combination = (operation: CombineOperation, first: CombinationView['sides'][0], second: CombinationView['sides'][1]): CombinationView => ({ operation, sides: [first, second] });
const recordedFrom = (from: unknown) => ({ criteria: {}, thresholds: {}, prefilter: {}, jev: {}, startedFrom: { origin: 'recorded', recorded: from } }) as never;
const fromFindings = { selectionId: 'x', analysisId: 'ana_1', question: 'Who speaks?', chosen: 'marked' as const, filter: '', filterWords: '', findings: 1, posts: 1, withoutPost: 0, excludedLeftOut: 0 };

describe('the words for a combination', () => {
  const [fuel, ships] = [record('a', 'fuel', true), record('b', 'ships', true)];

  it('never begin the name with a side’s, which may run from the right and turn the sentence round', () => {
    const names = (['either', 'both', 'first_not_second', 'only_first', 'only_second', 'no_answer', 'neither'] as const).map((o) => madeName(combination(o, fuel, ships)));
    expect(names).toEqual([
      'In “fuel” or “ships”',
      'In “fuel” and “ships”',
      'In “fuel”, but not “ships”',
      'Kept by “fuel”, left out by “ships”',
      'Kept by “ships”, left out by “fuel”',
      'Without an answer in “fuel” or “ships”',
      'Left out by both “fuel” and “ships”',
    ]);
  });

  it('name the sides of a combined side, and tell the writer each one’s numbers and criteria in whole sentences', () => {
    const either: Combination = combination('either', { ...fuel, kept: 1 }, ships);
    const c = combination('first_not_second', { ...record('c', 'harbour', true), madeBy: { kind: 'combined', combination: either } }, { ...record('d', 'prices', true), madeBy: { kind: 'findings', from: fromFindings } });
    expect(formula(c)).toBe('(“fuel” or “ships”), but not “prices”');
    const topic = writerTopic(c);
    for (const words of [
      'It kept 1 post and has no answer for 1 post. Topic: Posts about fuel. Coverage: none. Posts to leave out: No adverts. Relevance from 0.60, signal from 0.40. “ships” is',
      'The collection of “prices” never had 2 posts of this combination, so nobody judged them there.',
      'Chosen from 1 finding of the question “Who speaks?”.',
    ]) {
      expect(topic).toContain(words);
    }
  });

  it('say of each what an unanswered post is counted as', () => {
    for (const o of ['either', 'both', 'first_not_second', 'only_first', 'only_second', 'no_answer', 'neither'] as const) {
      expect(holdsSentence(combination(o, fuel, ships)), o).toMatch(/answer/);
    }
  });
});

describe('the pages around a combined selection', () => {
  const selection = (c: CombinationView): SelectionDetail => ({
    id: 'sel_c', name: 'Both', status: 'finished', createdAt: '2026-01-02T10:00:00.000Z', runId: null,
    stages: { read: 40, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 38, kept: 2 }, costUsd: 0, digests: [], combination: c,
    projectId: 'pro_1', projectName: 'Harbour', collection: { id: 'col_1', name: null, status: 'finished', createdAt: '2026-01-02T10:00:00.000Z', window: null },
    snapshot: null, madeFromDeleted: false,
  });
  const chosen = { ...record('b', 'ships', true), madeBy: { kind: 'findings' as const, from: fromFindings } };

  it('say beside the badge “complete” that the combining is finished and that what it was made of wasn’t complete (#162)', () => {
    const said = 'The combining is finished, but a selection it was made of was incomplete';
    const c = selection(combination('either', { ...record('a', 'fuel', true), incomplete: true }, record('b', 'ships', true)));
    for (const page of [<SelectionView selection={c} />, <SelectionRow selection={c} />]) expect(text(renderToStaticMarkup(page))).toContain(said);
    expect(incompleteWarning(c, 'finished')!.unusual).toBe('It was made from a combined selection, and one of the two it was combined from was incomplete.');
    expect(incompleteWarning(c, 'incomplete')!.unusual).toBe(
      'It was made from a selection where the walk that read the posts didn’t finish. It is a combined one, and one of the two it was combined from was incomplete.',
    );
    const whole = selection(combination('either', record('a', 'fuel', true), record('b', 'ships', true)));
    expect(text(renderToStaticMarkup(<SelectionRow selection={whole} />))).not.toContain('incomplete');
  });

  it('warn that it is nearly one of its originals, before it is made and on its page, and name the far larger one (#165)', () => {
    const near: CombinePreview = { ...preview, sides: [{ ...side('a', 'fuel'), kept: 61 }, { ...side('b', 'ships'), kept: 6 }] };
    const form = text(renderToStaticMarkup(<CombineForm preview={near} projectId="pro_1" />));
    expect(form.split('Nearly the same as “\u2068fuel\u2069”')).toHaveLength(2);
    expect(form.split('One is far larger than the other')).toHaveLength(2);
    expect(renderToStaticMarkup(<CombineForm preview={near} projectId="pro_1" />)).toContain('href="#/project/pro_1"');
    const made = { ...selection(combination('either', record('a', 'fuel', true), { ...record('b', 'ships', true), kept: 1 })), stages: { read: 40, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 36, kept: 4 } };
    const page = renderToStaticMarkup(<SelectionView selection={made} />);
    expect(text(page)).toContain('Nearly the same as “\u2068fuel\u2069”');
    expect(page).toContain('href="#/selection/a"');
    const gone = { ...made, combination: combination('either', record('a', 'fuel', false), { ...record('b', 'ships', true), kept: 1 }) };
    expect(text(renderToStaticMarkup(<SelectionView selection={gone} />))).not.toContain('Nearly the same');
  });

  it('offer the form of a side that has criteria, and the page of one that has none', () => {
    const html = renderToStaticMarkup(<SelectionView selection={selection(combination('either', record('a', 'fuel', true), chosen))} />);
    expect(html).toContain('href="#/selection/a/new"');
    expect(html).not.toContain('href="#/selection/b/new"');
    expect(text(html)).toContain('has no criteria either; its page says what it was made from');
    const gone = renderToStaticMarkup(<SelectionView selection={selection(combination('either', record('a', 'fuel', false), record('b', 'ships', false)))} />);
    expect(gone).not.toContain('/new"');
    expect(gone).toContain('Both were deleted.');
  });

  it('say on the compare page which of the two has no criteria, and why', () => {
    const side = (id: string, from: unknown) => ({ id, name: id, status: 'finished' as const, createdAt: '2026-01-02T10:00:00.000Z', runId: null, snapshot: recordedFrom(from) });
    const page = (first: unknown, second: unknown) =>
      text(renderToStaticMarkup(<CompareView comparison={{ projectId: 'p', projectName: 'Harbour', collectionId: 'c', first: side('sel_1', first), second: side('sel_2', second), groups: { read: 1, both: 1, onlyFirst: 0, onlySecond: 0, withoutAnswer: 0, neither: 0 }, fields: [] } satisfies Comparison} />));
    const combined = combination('either', record('a', 'fuel', true), chosen);
    expect(page(fromFindings, null)).toContain('The first selection was chosen from findings, so there');
    expect(page(null, combined)).toContain('The second selection was combined from two others, so there');
    expect(page(combined, fromFindings)).toContain('The first selection was combined from two others and the second was chosen from findings, so there');
    expect(page(combined, combined)).toContain('Both selections were combined from two others, so there');
    expect(page(null, fromChanges)).toContain('The second selection was made from a comparison of two collections, so there');
  });

  it('say of a group of a comparison that nothing filtered or judged it (#163)', () => {
    const { combination: _, ...own } = selection(combination('either', record('a', 'fuel', true), chosen));
    const page = text(renderToStaticMarkup(<SelectionView selection={{ ...own, fromChanges: { ...fromChanges, deleted: { earlier: false, later: false } }, costUsd: 0 }} />));
    expect(page).toContain('No model was asked; it cost nothing.');
    expect(page).not.toContain('Jev cost');
    expect(page).not.toContain('A filter can miss relevant posts');
  });

  it('say on the page of a run that ended after its merge that the merged collection is kept', () => {
    const run = (patch: Partial<RunSummary>) =>
      ({ id: 'run_1', projectId: 'p', projectName: 'Harbour', kind: 'combine', status: 'cancelled', error: null, createdAt: '2026-01-02T10:00:00.000Z', collectionId: 'col_m', selectionId: null, stats: { combine: { names: ['fuel', 'ships'] } }, ...patch }) as RunSummary;
    const page = (patch: Partial<RunSummary>) => renderToStaticMarkup(<CombineRun run={run(patch)} events={[]} cancelling={false} onCancel={() => {}} />);
    expect(page({})).toContain('href="#/collection/col_m"');
    expect(page({ collectionId: null })).not.toContain('is kept');
    expect(page({ status: 'done', selectionId: 'sel_c' })).not.toContain('is kept');
  });

  it('offer a merged collection its first selection by criteria while none has criteria', () => {
    const page = (selections: SelectionDetail[]) =>
      renderToStaticMarkup(
        <CollectionView
          collection={{ id: 'col_m', projectId: 'p', projectName: 'Harbour', name: null, status: 'finished', createdAt: '2026-01-02T10:00:00.000Z', window: null, runId: null, channelCount: 1, channels: [], snapshot: null, counts: { read: 1, withoutText: 0, droppedByPrefilter: null, judged: null, withoutAnswer: null, selectionId: null }, selections, merged: { parts: [], postsInSeveral: 0, commentSets: 0, editedPosts: 0, sharedTime: 1, uneven: false } } as unknown as CollectionDetail}
        />,
      );
    const combined = selection(combination('either', record('a', 'fuel', true), chosen));
    const { combination: _, ...own } = combined;
    expect(page([combined, { ...own, fromFindings: { ...fromFindings, deleted: false } }])).toContain('Make a selection by criteria');
    expect(page([combined, own])).not.toContain('Make a selection by criteria');
  });
});
