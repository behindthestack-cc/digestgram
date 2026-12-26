import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { PostBody } from '../src/client/questions/PostDialog.js';
import { facetsOf, filterFindings, filterToParams, NO_FILTER, NO_SORT, paramsToFilter } from '../src/shared/findingFilter.js';
import { filterWords } from '../src/shared/findingChoice.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';

/** A marked day on the page of a question (#150). */

const analysis = (patch: Partial<AnalysisView> = {}): AnalysisView => ({
  id: 'ana_1', selectionId: 'sel_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00.000Z', status: 'finished',
  question: 'What happened?', posts: 4, postsRead: 4, findings: 2, unverified: 0, corrected: 0, postsWithFindings: 2,
  madeFrom: null, origins: undefined, excluded: 0, excludedSince: 0, projectId: 'pro_1', projectName: 'Harbour', collectionId: 'col_1',
  selectionName: null, columns: [{ name: 'when', description: 'the day', type: 'text', values: [] }], language: 'English',
  reader: 'test/reader', parts: [{ number: 1, posts: 4, state: 'read', error: null }], reconciler: 'test/reconciler',
  answer: null, costUsd: 0.01, reading: { status: 'done', error: null }, ...patch,
});

const long = 'The day doesn’t fit the post: it says ۵ دی, which is 26 December 2026.';
const finding = (patch: Partial<FindingView> = {}): FindingView => ({
  id: 1, number: 1, part: 1, excluded: false, excludedReason: null, channelId: '5', postId: 7, quote: '۵ دی برگزار شد',
  readerQuote: null, quoteStart: 0, quoteEnd: 3, translation: 'It was held', verified: true, reason: null,
  values: [{ value: '2026-11-26 (۵ دی)' }], dayMarks: undefined, origins: undefined, channel: 'Harbour news', date: 1_798_000_000, url: 'https://t.me/harbour/7', ...patch,
});
const marked = finding({ dayMarks: [{ column: 0, rule: 'converted', words: '۵ دی', expected: ['2026-12-26'], short: 'the post says 26 Dec 2026', long }] });
const right = finding({ id: 2, number: 2, values: [{ value: '2026-12-26 (۵ دی)' }] });

const page = (a: AnalysisView, findings: FindingView[], day: boolean | null = null) =>
  renderToStaticMarkup(<AnalysisBody analysis={a} findings={findings} view={{ filter: { ...NO_FILTER, day }, sort: NO_SORT, onChange: () => {} }} />);
const text = (markup: string) => markup.replace(/<[^>]+>/g, '');

const answer = { sections: [{ title: '', statements: [{ text: 'It was held.', findings: [1], takenOut: 0 }] }], groups: [], names: [], model: 'm', writtenAt: '2026-01-03T00:00:00.000Z', costUsd: 0.01 };

describe('the page of an analysis with a marked day', () => {
  it('shows the mark short in the table, whole when opened, and counts it', () => {
    const shown = text(page(analysis(), [marked, right]));
    expect(shown).toContain('2026-11-26 (۵ دی)');
    expect(shown).toContain('Day doesn’t fit: the post says 26 Dec 2026');
    expect(shown).toContain('it says ۵ دی, which is 26 December 2026.');
    expect(shown).toContain('In 1 finding a day doesn’t fit its post.');
    expect(shown).not.toContain('isn’t given');
    expect(text(page(analysis({ answer: { ...answer, daysChecked: true } }), [marked]))).toContain('The answer isn’t given that day.');
    expect(shown).not.toMatch(/checked/i);
  });

  it('says once that an older answer was written before, and offers to write it again', () => {
    const old = text(page(analysis({ answer }), [marked, right]));
    expect(old.split('written before days were checked').length - 1).toBe(1);
    expect(old).toContain('Write the answer again');
    expect(old).not.toContain('isn’t given');
    expect(text(page(analysis({ answer: { ...answer, daysChecked: true } }), [marked, right]))).not.toContain('written before');
    expect(text(page(analysis({ answer }), [right]))).not.toContain('written before');
    // The marked finding was held back when it was written, or no model wrote anything.
    expect(text(page(analysis({ answer: { ...answer, heldBack: [1] } }), [marked, right]))).not.toContain('written before');
    expect(text(page(analysis({ answer: { ...answer, sections: [], model: null } }), [marked, right]))).not.toContain('written before');
  });

  it('says nothing about marks where no day is wrong', () => {
    const shown = text(page(analysis(), [right]));
    expect(shown).not.toContain('doesn’t fit');
  });

  it('shows the whole mark in the opened finding', () => {
    const post = { channel: 'Harbour news', date: 1_798_000_000, capturedAt: '2026-12-28T00:00:00.000Z', views: 3, url: 'u', text: '۵ دی برگزار شد' };
    const shown = text(renderToStaticMarkup(<PostBody analysis={analysis()} finding={marked} post={post} onGo={() => {}} />));
    expect(shown).toContain('it says ۵ دی, which is 26 December 2026.');
  });
});

describe('the filter by marked days', () => {
  const columns = analysis().columns;
  const filter = (day: boolean | null) => ({ ...NO_FILTER, day });

  it('takes the marked or the others, and counts both', () => {
    expect(filterFindings([marked, right], filter(true), columns)).toEqual([marked]);
    expect(filterFindings([marked, right], filter(false), columns)).toEqual([right]);
    expect(facetsOf([marked, right], filter(null), columns).day).toEqual({ marked: 1, unmarked: 1 });
  });

  it('is kept in the address and named for a selection made from it', () => {
    const params = filterToParams(filter(true), NO_SORT);
    expect(paramsToFilter(params).filter.day).toBe(true);
    expect(filterWords(filter(true), columns, [marked])).toBe('a day doesn’t fit the post');
  });

  it('is offered only where a column holds full days', () => {
    expect(text(page(analysis(), [marked], true))).toContain('1 of 1 finding');
    expect(facetsOf([right], filter(null), columns).day).toEqual({ marked: 0, unmarked: 1 });
  });
});
