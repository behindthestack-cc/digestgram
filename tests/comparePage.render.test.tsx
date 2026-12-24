import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompareView } from '../src/client/pages/Compare.js';
import { ComparedVerdicts } from '../src/client/compare/ComparedVerdicts.js';
import { CompareChooser } from '../src/client/compare/CompareChooser.js';
import type { Comparison, ComparedSelection } from '../src/shared/compare.js';
import type { GroupCounts } from '../src/shared/postPages.js';
import { compareSnapshots } from '../src/shared/snapshotCompare.js';
import { recorded, reconstructed, selectionV2, unknown, type SelectionSnapshot } from '../src/server/snapshot.js';

/** The Compare page: equal selections, no common post, posts without an answer (#87). */

const snapshot: SelectionSnapshot = selectionV2.parse({
  version: 2,
  criteria: { topicStatement: recorded('Life in rock pools'), coverage: recorded(['Crabs']), filterRules: recorded(['Drop posts about boats']) },
  thresholds: { relevanceThreshold: recorded(0.55), minSignal: recorded(0.35) },
  prefilter: {
    minTextLength: recorded(40), minViews: recorded(0), dropForwards: recorded(false), dropLinkOnly: recorded(true),
    dropAdPatterns: recorded(true), adPatterns: recorded([]), nearDuplicateThreshold: recorded(3), languages: recorded([]),
    linkOnlyMinLetters: recorded(10), scriptMinLetters: recorded(20), scriptMinShare: recorded(0.5), simhashBits: recorded(64),
    shingles: recorded([{ minWords: 0, size: 2 }]), languageScripts: recorded({}),
  },
  jev: {
    enabled: recorded(true), model: recorded('typesafe/jev-1.16'), maxCharsPerPost: recorded(2000),
    maxPostsPerRequest: recorded(10), maxCharsPerRequest: recorded(8000), askKind: recorded(true),
  },
  wording: recorded(1),
  dropKinds: recorded(['promotion', 'off_topic']),
  startedFrom: recorded(null),
});

const side = (id: string, runId: string | null, s: SelectionSnapshot | null): ComparedSelection => ({
  id, name: null, status: 'finished', createdAt: id === 'sel_1' ? '2026-03-01T10:00:00.000Z' : '2026-03-02T10:00:00.000Z', runId, snapshot: s,
});

const comparisonOf = (groups: GroupCounts, second: SelectionSnapshot | null): Comparison => {
  const first = side('sel_1', 'run_1', snapshot);
  const other = side('sel_2', null, second);
  return {
    projectId: 'prj_1', projectName: 'Rock pools', collectionId: 'col_1', first, second: other, groups,
    fields: compareSnapshots(first.snapshot, other.snapshot),
  };
};

const render = (c: Comparison) => renderToStaticMarkup(<CompareView comparison={c} />);
const groups = (patch: Partial<GroupCounts>): GroupCounts => ({ read: 100, both: 0, onlyFirst: 0, onlySecond: 0, withoutAnswer: 0, neither: 0, ...patch });

describe('two equal selections', () => {
  const html = render(comparisonOf(groups({ both: 30, neither: 70 }), structuredClone(snapshot)));

  it('says that nothing differs, and keeps what is the same one click away', () => {
    expect(html).toContain('Nothing differs');
    expect(html).toMatch(/<details[^>]*>\s*<summary[^>]*>The same in both \(\d+\)/);
    expect(html).not.toContain('Without an answer in at least one.');
  });

  it('calls the two by their names, with first and second, says what "in" means, and offers the swap', () => {
    expect(html).toContain('Selection made by the run');
    expect(html).toContain('first');
    expect(html).toContain('second');
    expect(html).toContain('kept it');
    expect(html).toContain('href="#/compare/sel_2/sel_1"');
    expect(html).toContain('href="#/selection/sel_1"');
  });

  it('has the five groups add up to the posts read', () => {
    for (const text of ['In both', 'Only in ', 'Without an answer', 'In neither', 'Posts read', '100', '70', '30']) expect(html).toContain(text);
  });
});

describe('the order of the page', () => {
  it('has the numbers before the settings, which can be a long list for an old selection', () => {
    const html = render(comparisonOf(groups({ both: 30, onlyFirst: 5, neither: 65 }), null));
    expect(html.indexOf('Posts read')).toBeGreaterThan(-1);
    expect(html.indexOf('Posts read')).toBeLessThan(html.indexOf('What differs'));
  });
});

describe('a value that is the same in both, but known in different ways', () => {
  it('says which of the two was reconstructed', () => {
    const other = structuredClone(snapshot);
    other.prefilter.scriptMinShare = reconstructed(0.5, 'the code of that version');
    const same = render(comparisonOf(groups({ both: 100 }), other)).split('The same in both')[1];
    expect(same).toMatch(/second: 0\.5 <span[^>]*>\(reconstructed from the code of that version\)/);
    expect(same).toContain('first: 0.5');
  });
});

describe('the state of a compared selection', () => {
  const withSecond = (patch: Partial<ComparedSelection>) => {
    const c = comparisonOf(groups({ both: 10, withoutAnswer: 90 }), structuredClone(snapshot));
    return render({ ...c, second: { ...c.second, ...patch } });
  };

  it('is said when it is being made or incomplete, and not when it is complete', () => {
    expect(withSecond({ status: 'being_made' })).toContain('The second selection is being made');
    expect(withSecond({ status: 'being_made' })).toContain('the moment you opened this page');
    expect(withSecond({ status: 'incomplete' })).toContain('The second selection is incomplete');
    expect(withSecond({ status: 'incomplete' })).toContain('or a request to Jev failed');
    expect(withSecond({ status: 'incomplete' })).toContain('href="#/selection/sel_2/new/ask-again"');
    expect(withSecond({})).not.toMatch(/The (first|second) selection is/);
  });

  it('is said when Jev was off, because its scores then say nothing', () => {
    const off = structuredClone(snapshot);
    off.jev.enabled = recorded(false);
    expect(withSecond({ snapshot: off })).toContain('Jev was off for the second selection');
    // The conversion of an old database works it out from the verdicts.
    off.jev.enabled = reconstructed(false, 'verdicts that all keep the post, and no Jev request');
    expect(withSecond({ snapshot: off })).toContain('Jev was off for the second selection');
    expect(withSecond({})).not.toContain('Jev was off');
  });
});

describe('two selections without a common post', () => {
  const other = structuredClone(snapshot);
  other.criteria.topicStatement = recorded('Life in salt marshes');
  other.thresholds.relevanceThreshold = recorded(0.4);
  other.jev.model = unknown;
  const html = render(comparisonOf(groups({ onlyFirst: 20, onlySecond: 25, neither: 55 }), other));

  it('shows what differs with both values, and the unknown apart from it', () => {
    const [differs, rest] = html.split('The same in both');
    for (const text of ['Life in rock pools', 'Life in salt marshes', 'Relevance threshold', '0.55', '0.40', 'Not known for the second']) {
      expect(differs).toContain(text);
    }
    expect(differs).not.toContain('Drop posts about boats');
    expect(rest).toContain('Drop posts about boats');
  });

  it('says that no post is in both', () => {
    expect(html).toContain('No post is in both');
  });

  it('does not claim that they asked for different things when nothing says so', () => {
    const equal = render(comparisonOf(groups({ onlyFirst: 20, neither: 80 }), structuredClone(snapshot)));
    expect(equal).toContain('No post is in both');
    expect(equal).not.toContain('asked for different things');
  });
});

describe('a selection with posts without an answer', () => {
  const html = render(comparisonOf(groups({ both: 10, withoutAnswer: 4, neither: 86 }), null));

  it('says that they are not drops', () => {
    expect(html).toContain('not drops');
  });

  it('knows nothing of a selection without a snapshot', () => {
    expect(html).toContain('The second selection didn’t record these');
    expect(html).not.toContain('Nothing differs');
  });
});

describe('the verdicts of one post', () => {
  const html = renderToStaticMarkup(
    <ComparedVerdicts
      compared={{
        group: 'no_answer',
        first: { stage: 'dropped_jev', reason: 'jev_off_topic', jev: { relevance: 0.2, signal: 0.6, kind: null, keep: false, reason: 'jev_off_topic' } },
        second: { stage: 'no_answer', reason: null, jev: null },
      }}
    />,
  );

  it('are on one line on a wide screen and below each other on a narrow one, marked first and second', () => {
    expect(html).toContain('sm:flex-row');
    for (const text of ['first', '0.20', 'Off topic', 'second', 'Without an answer']) expect(html).toContain(text);
  });
});

describe('the choice of two selections on a collection', () => {
  const selections = [
    { id: 'sel_1', name: null, runId: 'run_1', createdAt: '2026-03-01T10:00:00.000Z' },
    { id: 'sel_2', name: 'Wide', runId: null, createdAt: '2026-03-02T10:00:00.000Z' },
  ];

  it('is offered only with at least two', () => {
    expect(renderToStaticMarkup(<CompareChooser selections={selections.slice(0, 1)} />)).toBe('');
    const html = renderToStaticMarkup(<CompareChooser selections={selections} />);
    expect(html).toContain('href="#/compare/sel_1/sel_2"');
    expect(html).toContain('Compare');
    expect(html).toContain('Wide, ');
  });
});

describe('the words on the page (#93)', () => {
  const other = structuredClone(snapshot);
  other.thresholds.relevanceThreshold = recorded(0.4);
  const c = comparisonOf(groups({ onlyFirst: 20, neither: 80 }), other);
  const html = render({ ...c, first: { ...c.first, name: 'Crabs only' }, second: { ...c.second, name: 'Anemones only' } });

  it('names a side “the first” with its short name behind, not with its date', () => {
    expect(html).toContain('Only in the first (Crabs only)');
    expect(html).toContain('Only in the second (Anemones only)');
    expect(html).toContain('Crabs only, Mar 1, 2026');
    expect(html.split('Which posts are in each')[1]!.split('What differs')[0]).not.toContain('2026');
  });
});

describe('a few posts without an answer in one of the two (#93)', () => {
  const c = comparisonOf(groups({ both: 10, withoutAnswer: 24, neither: 5_462 }), structuredClone(snapshot));
  const stages = { read: 5_496, droppedByPrefilter: 0, withoutAnswer: 24, droppedByJev: 4_400, kept: 1_072 };
  const html = render({ ...c, second: { ...c.second, status: 'incomplete', brokeOff: false, stages } });

  it('are counted on its card with the way to ask again, without a box', () => {
    expect(html).toContain('24 without an answer');
    expect(html).toContain('href="#/selection/sel_2/new/ask-again"');
    expect(html).not.toContain('is incomplete');
  });

  it('are not asked for again when a filtering was stopped with every post judged', () => {
    const all = render({ ...c, second: { ...c.second, status: 'incomplete', brokeOff: true, stages: { ...stages, withoutAnswer: 0, kept: 1_096 } } });
    expect(all).toContain('The second selection is incomplete');
    expect(all).toContain('every post read was judged');
    expect(all).not.toContain('ask-again');
  });
});

describe('rules nobody knows for either of two selections, one made from the other (#93)', () => {
  const first = structuredClone(snapshot);
  first.prefilter.minViews = unknown;
  first.thresholds.minSignal = unknown;
  const second = structuredClone(snapshot);
  second.prefilter.minViews = unknown;
  second.startedFrom = recorded('sel_1');
  const c = comparisonOf(groups({ both: 100 }), second);
  const html = render({ ...c, first: { ...c.first, snapshot: first }, fields: compareSnapshots(first, second) });

  it('leaves them out, and shows what only one side knows', () => {
    expect(html).not.toContain('Fewest views');
    expect(html).toContain('Signal threshold');
    expect(html).not.toContain('Not known for');
  });
});

describe('values that only one of the two knows (#66)', () => {
  const old = structuredClone(snapshot);
  old.thresholds = { relevanceThreshold: unknown, minSignal: unknown };
  old.prefilter.minViews = unknown;
  const lowered = structuredClone(snapshot);
  lowered.thresholds = { relevanceThreshold: recorded(0.3), minSignal: recorded(0.15) };
  lowered.prefilter.minViews = unknown;
  const differencesOf = (first: SelectionSnapshot, second: SelectionSnapshot) => {
    const c = comparisonOf(groups({ both: 40, onlySecond: 25, neither: 35 }), second);
    return render({ ...c, fields: compareSnapshots(first, second) }).split('What differs')[1]!.split('The same in both')[0]!;
  };

  it('stand open where nothing else differs, and the page says why it can’t tell', () => {
    const html = differencesOf(old, lowered);
    expect(html).toContain('The first selection didn’t record these, so this page can’t say for sure what differs.');
    const open = html.split('<details')[0]!;
    for (const text of ['Relevance threshold', '0.30', 'Signal threshold', '0.15', 'unknown']) expect(open).toContain(text);
    expect(html).not.toContain('Nothing that is known differs');
    // Known to neither, so it says nothing about the difference and stays folded.
    expect(open).not.toContain('Fewest views');
    expect(html).toContain('What isn’t known (1)');
    expect(differencesOf(lowered, old)).toContain('The second selection didn’t record these');
  });

  it('are said to be missing on both sides where each knows what the other doesn’t', () => {
    const other = structuredClone(old);
    const one = structuredClone(old);
    one.thresholds.minSignal = recorded(0.35);
    other.thresholds.relevanceThreshold = recorded(0.3);
    expect(differencesOf(one, other)).toContain('Each selection has values here that the other didn’t record');
  });

  it('are folded away below a real difference', () => {
    const other = structuredClone(lowered);
    other.criteria.topicStatement = recorded('Life in salt marshes');
    const html = differencesOf(old, other);
    expect(html).toContain('What isn’t known (3)');
    expect(html.split('<details')[0]).not.toContain('Relevance threshold');
  });
});
