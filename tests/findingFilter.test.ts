import { describe, expect, it } from 'vitest';
import {
  NO_FILTER,
  facetsOf,
  filterFindings,
  filterToParams,
  paramsToFilter,
  sortFindings,
  type FindingFilter,
  type FindingSort,
} from '../src/shared/findingFilter.js';
import type { UnifiedName } from '../src/shared/answers.js';
import type { Column, FindingView } from '../src/shared/questions.js';

/** Which findings a filter means and in which order they are (#108). The page, #113 and #115 use it. */

const columns: Column[] = [
  { name: 'Side', description: '', type: 'list', values: ['for', 'against', 'unclear'] },
  { name: 'Speaker', description: '', type: 'text', values: [] },
];

const day = (d: string) => Date.parse(`${d}T12:00:00Z`) / 1000;

let n = 0;
const finding = (patch: Partial<FindingView> & { side?: string; speaker?: string } = {}): FindingView => {
  const { side = 'for', speaker = '', ...rest } = patch;
  n++;
  return {
    id: n,
    number: n,
    part: 1,
    excluded: false,
    excludedReason: null,
    channelId: '1',
    postId: n,
    quote: 'the wall',
    readerQuote: null,
    quoteStart: 0,
    quoteEnd: 8,
    translation: 'the wall',
    verified: true,
    reason: null,
    values: [{ value: side }, { value: speaker }],
    channel: 'Alpha',
    date: day('2026-03-02'),
    url: null,
    ...rest,
  };
};

const table = () => {
  n = 0;
  return [
    finding({ side: 'for', speaker: 'M. Ali', quote: 'دیوار باید ساخته شود', translation: 'The wall must be built', channelId: '1', channel: 'Alpha', date: day('2026-03-01') }),
    finding({ side: 'against', speaker: 'Mohammad Ali', quote: 'Стена не нужна', translation: 'No wall is needed', channelId: '2', channel: 'Beta', date: day('2026-03-02') }),
    finding({ side: 'unclear', speaker: 'Zed', verified: false, channelId: '2', channel: 'Beta', date: day('2026-03-03') }),
    finding({ side: 'for', speaker: '', excluded: true, channelId: '1', channel: 'Alpha', date: day('2026-03-04') }),
    finding({ side: 'for', speaker: 'Anna', channelId: null, channel: null, postId: null, date: null, verified: false }),
  ];
};

const names: UnifiedName[] = [{ column: 'Speaker', value: 'M. Ali', shownAs: 'Mohammad Ali' }];
const filter = (patch: Partial<FindingFilter> = {}): FindingFilter => ({ ...NO_FILTER, ...patch });
const numbers = (f: Partial<FindingFilter>) => filterFindings(table(), filter(f), columns, names).map((r) => r.number);

describe('which findings a filter means', () => {
  it('without a filter is all of them', () => expect(numbers({})).toEqual([1, 2, 3, 4, 5]));

  it('filters by channel, day in UTC, verified and excluded', () => {
    expect(numbers({ channel: '2' })).toEqual([2, 3]);
    expect(numbers({ from: '2026-03-02', to: '2026-03-03' })).toEqual([2, 3]);
    expect(numbers({ verified: false })).toEqual([3, 5]);
    expect(numbers({ excluded: true })).toEqual([4]);
    expect(numbers({ excluded: false, verified: true })).toEqual([1, 2]);
  });

  it('searches quote and translation with the search’s own rules', () => {
    // Capitals, the Arabic kaf and yeh as the Persian ones, words in any order, a phrase in quotation marks.
    expect(numbers({ q: 'ديوار' })).toEqual([1]);
    expect(numbers({ q: 'СТЕНА' })).toEqual([2]);
    expect(numbers({ q: 'wall built' })).toEqual([1]);
    expect(numbers({ q: '"no wall"' })).toEqual([2]);
    expect(numbers({ q: '"wall no"' })).toEqual([]);
  });

  it('filters a fixed column by its value, a free one by its unified name and by text', () => {
    expect(numbers({ values: { 0: 'against' } })).toEqual([2]);
    expect(numbers({ values: { 1: 'Mohammad Ali' } })).toEqual([1, 2]);
    expect(numbers({ texts: { 1: 'mohammad' } })).toEqual([1, 2]);
    expect(numbers({ texts: { 1: 'ann' } })).toEqual([5]);
    expect(numbers({ values: { 1: '' } })).toEqual([4]);
  });

  it('counts each value under all the other filters', () => {
    const facets = facetsOf(table(), filter({ values: { 0: 'for' }, excluded: false }), columns, names);
    // The column's own filter doesn't narrow its counts, the others do.
    expect(facets.columns[0]).toEqual([
      { value: 'for', count: 2 },
      { value: 'against', count: 1 },
      { value: 'unclear', count: 1 },
    ]);
    expect(facets.columns[1]).toEqual([
      { value: 'Anna', count: 1 },
      { value: 'Mohammad Ali', count: 1 },
    ]);
    expect(facets.channels).toEqual([{ value: '1', label: 'Alpha', count: 1 }]);
    expect(facets.excluded).toEqual({ yes: 1, no: 2 });
    expect(facets.verified).toEqual({ yes: 1, no: 1 });
  });

  it('shows no counts for a free column that the answer unified nothing in', () => {
    expect(facetsOf(table(), filter(), columns, []).columns[1]).toBeNull();
  });
});

describe('the order of the findings', () => {
  const sorted = (key: FindingSort['key'], desc = false, rows = table()) => sortFindings(rows, { key, desc }).map((r) => r.number);

  it('keeps empty and “unclear” last in both directions, and is total by the number', () => {
    expect(sorted('c1')).toEqual([5, 1, 2, 3, 4]);
    expect(sorted('c1', true)).toEqual([3, 2, 1, 5, 4]);
    expect(sorted('c0')).toEqual([2, 1, 4, 5, 3]);
    expect(sorted('c0', true)).toEqual([1, 4, 5, 2, 3]);
    expect(sorted('date')).toEqual([1, 2, 3, 4, 5]);
    expect(sorted('date', true)).toEqual([4, 3, 2, 1, 5]);
    expect(sorted('channel')).toEqual([1, 4, 2, 3, 5]);
    expect(sorted('verified')).toEqual([1, 2, 4, 3, 5]);
    expect(sorted('excluded', true)).toEqual([4, 1, 2, 3, 5]);
    expect(sorted('number', true)).toEqual([5, 4, 3, 2, 1]);
  });

  it('follows the language of the values', () => {
    n = 0;
    const persian = ['گل', 'پدر', 'ژاله', 'زن', 'کتاب', 'باد'].map((speaker) => finding({ speaker }));
    expect(sortFindings(persian, { key: 'c1', desc: false }).map((f) => f.values[1]!.value)).toEqual(['باد', 'پدر', 'زن', 'ژاله', 'کتاب', 'گل']);
    const russian = ['ёлка', 'ель', 'яма', 'Арбуз', 'ежик'].map((speaker) => finding({ speaker }));
    expect(sortFindings(russian, { key: 'c1', desc: false }).map((f) => f.values[1]!.value)).toEqual(['Арбуз', 'ежик', 'ёлка', 'ель', 'яма']);
    const numbered = ['post 10', 'post 9', 'Post 1'].map((speaker) => finding({ speaker }));
    expect(sortFindings(numbered, { key: 'c1', desc: false }).map((f) => f.values[1]!.value)).toEqual(['Post 1', 'post 9', 'post 10']);
  });
});

describe('the filter in the address', () => {
  it('comes back from its parameters as it went in', () => {
    const value = filter({ q: 'دیوار "no wall"', channel: '-100123', from: '2026-03-01', verified: true, excluded: false, values: { 0: 'for', 1: '' }, texts: { 1: 'a&b=c' } });
    const sort: FindingSort = { key: 'c1', desc: true };
    const params = filterToParams(value, sort);
    expect(paramsToFilter(new URLSearchParams(params.toString()))).toEqual({ filter: value, sort });
  });

  it('keeps two filters apart by a prefix, and ignores what it doesn’t know', () => {
    const params = new URLSearchParams(filterToParams(filter({ channel: '1' }), { key: 'number', desc: false }, 'a.').toString());
    expect(paramsToFilter(params, 'b.').filter).toEqual(NO_FILTER);
    expect(paramsToFilter(params, 'a.').filter.channel).toBe('1');
    expect(paramsToFilter(new URLSearchParams('sort=nope&v=maybe&c99x=1'))).toEqual({ filter: NO_FILTER, sort: { key: 'number', desc: false } });
    expect(filterToParams(NO_FILTER, { key: 'number', desc: false }).toString()).toBe('');
  });
});
