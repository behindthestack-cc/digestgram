import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import { PostBody } from '../src/client/questions/PostDialog.js';
import { Findings } from '../src/client/questions/Findings.js';
import { QuestionRows } from '../src/client/questions/QuestionList.js';
import { columnsShown, hideColumn, moveColumn } from '../src/client/questions/columnView.js';
import { NO_FILTER, NO_SORT, type FindingFilter, type FindingSort } from '../src/shared/findingFilter.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { RunSummary } from '../src/shared/types.js';

/** What the page of a question shows while the findings are worked with (#108). */

const analysis = (patch: Partial<AnalysisView> = {}): AnalysisView => ({
  id: 'ana_1',
  selectionId: 'sel_1',
  runId: 'run_1',
  createdAt: '2026-01-02T10:00:00.000Z',
  status: 'finished',
  question: 'Who speaks about the wall?',
  posts: 40,
  postsRead: 40,
  findings: 2,
  unverified: 1,
  corrected: 0,
  postsWithFindings: 2,
  madeFrom: null,
  origins: undefined,
  excluded: 0,
  excludedSince: 0,
  projectId: 'pro_1',
  projectName: 'Harbour',
  collectionId: 'col_1',
  selectionName: null,
  columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against', 'unclear'] }],
  language: 'English',
  reader: 'test/reader',
  parts: [{ number: 1, posts: 40, state: 'read', error: null }],
  reconciler: 'test/reconciler',
  answer: null,
  costUsd: 0.012,
  reading: { status: 'done', error: null },
  ...patch,
});

const finding = (patch: Partial<FindingView> = {}): FindingView => ({
  id: 1,
  number: 1,
  part: 1,
  excluded: false,
  excludedReason: null,
  channelId: '5',
  postId: 7,
  quote: 'دیوار باید ساخته شود',
  readerQuote: null,
  quoteStart: 0,
  quoteEnd: 21,
  translation: 'The wall has to be built',
  verified: true,
  reason: null,
  values: [{ value: 'for' }],
  dayMarks: undefined,
  origins: undefined,
  channel: 'Harbour news',
  date: 1_760_000_000,
  url: 'https://t.me/harbour/7',
  ...patch,
});


const view = (filter: Partial<FindingFilter> = {}, sort: FindingSort = NO_SORT) => ({ filter: { ...NO_FILTER, ...filter }, sort, onChange: () => {} });
const html = (a: AnalysisView, findings: FindingView[], filter?: Partial<FindingFilter>) =>
  renderToStaticMarkup(<AnalysisBody analysis={a} findings={findings} view={view(filter)} />);
const count = (text: string, part: string) => text.split(part).length - 1;

describe('the table of findings', () => {
  it('shows right-to-left text cell by cell, numbers and links too', () => {
    const page = html(analysis({ unverified: 0 }), [finding({ values: [{ value: 'موافق' }], channel: 'اخبار بندر' })]);
    expect(page).toContain('<blockquote dir="auto"');
    expect(page).toContain('<span dir="auto" class="block">موافق</span>');
    expect(page).toContain('<bdi>اخبار بندر</bdi>');
    expect(count(page, 'dir="auto" class="me-2')).toBeGreaterThan(0);
  });

  it('keeps a long quote whole, with its line breaks', () => {
    const long = `${'دیوار باید ساخته شود '.repeat(300)}\n\nend`;
    const page = html(analysis({ unverified: 0 }), [finding({ quote: long, translation: long })]);
    expect(page).toContain(long);
    expect(page).toContain('whitespace-pre-wrap');
  });

  it('says once what it is when there are no findings at all, and shows no filters', () => {
    const page = html(analysis({ findings: 0, unverified: 0, postsWithFindings: 0 }), []);
    expect(page).toContain('Nothing about this question was found in them.');
    expect(page).not.toContain('<table');
    expect(page).not.toContain('Filter and sort');
  });

  it('shows only unverified findings as unverified and counts nothing', () => {
    const page = html(analysis({ unverified: 2 }), [finding({ verified: false }), finding({ id: 2, number: 2, verified: false })]);
    expect(count(page, '>unverified<')).toBe(2);
    expect(count(page, 'marked “unverified”')).toBe(1);
    expect(page).not.toContain('Counted from the verified findings');
  });

  it('strikes an excluded finding through, keeps its number and its reason, and offers to take it back', () => {
    const page = html(analysis({ excluded: 1 }), [finding({ excluded: true, excludedReason: 'about a <other> wall' })]);
    expect(page).toContain('line-through');
    expect(page).toContain('#1');
    expect(page).toContain('about a &lt;other&gt; wall');
    expect(page).toContain('Take back');
    expect(page).not.toContain('>Exclude<');
  });

  it('shows what the filter means and offers to exclude all of it at once', () => {
    const findings = [finding(), finding({ id: 2, number: 2, verified: false, quote: 'something else', translation: 'something else' })];
    const page = html(analysis(), findings, { verified: true });
    expect(page).toContain('1 of 2 findings');
    expect(page).not.toContain('something else');
    expect(page).toContain('Exclude all 1');
    expect(html(analysis(), findings)).not.toContain('Exclude all');
  });

  it('says once that nothing matches the filter', () => {
    const page = html(analysis(), [finding()], { q: 'nowhere' });
    expect(page).toContain('0 of 1 finding');
    expect(page).not.toContain('<table');
  });

  it('says how many findings were excluded since the answer, and offers to write it again', () => {
    const answer = { sections: [], groups: [], names: [], model: 'test/reconciler', writtenAt: '2026-01-02T10:00:00.000Z', costUsd: 0 };
    const page = html(analysis({ answer, excluded: 3, excludedSince: 2 }), [finding()]);
    expect(page).toContain('2 findings were excluded since this answer was written');
    expect(page).toContain('Write the answer again');
    const priced = renderToStaticMarkup(<AnalysisBody analysis={analysis({ answer, excluded: 3, excludedSince: 2 })} findings={[finding()]} rewriteCost={{ costUsd: 0.03, costHighUsd: 0.03 }} />);
    expect(priced).toContain('about $0.03');
    expect(html(analysis({ answer, excluded: 1, excludedSince: 0 }), [finding()])).not.toContain('Write the answer again');
  });

  it('doesn’t say that nothing was found where every finding was excluded', () => {
    const answer = { sections: [], groups: [], names: [], model: null, writtenAt: '2026-01-02T10:00:00.000Z', costUsd: 0 };
    const page = html(analysis({ answer, findings: 2, unverified: 1, excluded: 1 }), [finding({ excluded: true }), finding({ id: 2, number: 2, verified: false })]);
    expect(page).not.toContain('found nothing');
    expect(page).toContain('every verified finding had been excluded by hand');
    expect(html(analysis({ answer, findings: 1, unverified: 1 }), [finding({ verified: false })])).toContain('found nothing about this question that could be checked');
  });

  it('offers no excluding while a job runs', () => {
    const page = html(analysis({ status: 'running' }), [finding(), finding({ id: 2, number: 2, excluded: true, excludedReason: 'why not' })], { q: 'wall' });
    expect(page).toContain('why not');
    expect(page).not.toMatch(/>Exclude<|>Exclude all|>Take back<|>Change reason</);
  });

  it('offers nothing in a trial’s table that doesn’t work there', () => {
    const page = renderToStaticMarkup(<Findings columns={analysis().columns} findings={[finding()]} />);
    expect(page).toContain('Telegram');
    expect(page).not.toMatch(/Stored post|>Exclude<|cursor-pointer text-accent/);
  });

  it('says which analysis it was written from, and that one was deleted', () => {
    const from = html(analysis({ madeFrom: { id: 'ana_0', createdAt: '2026-01-01T10:00:00.000Z', deleted: false } }), [finding()]);
    expect(from).toContain('href="#/analysis/ana_0"');
    const gone = html(analysis({ madeFrom: { id: 'ana_0', createdAt: null, deleted: true } }), [finding()]);
    expect(gone).toContain('which was deleted');
    expect(gone).not.toContain('href="#/analysis/ana_0"');
  });
});

describe('the opened post', () => {
  const post = { channel: 'Harbour news', date: 1_760_000_000, capturedAt: '2026-01-01T09:00:00.000Z', views: 1234, url: 'https://t.me/harbour/7', text: 'before\nدیوار باید ساخته شود\n<b>after</b>' };
  const answer = {
    model: 'test/reconciler',
    writtenAt: '2026-01-02T10:00:00.000Z',
    costUsd: 0,
    names: [],
    sections: [{ title: '', statements: [{ text: 'They want the wall.', findings: [1], takenOut: 0 }] }],
    groups: [{ text: 'The wall is needed', findings: [1, 2], channels: 2, copying: 0, texts: 2, forwards: 0 }],
  };
  const body = (f: FindingView) => renderToStaticMarkup(<PostBody analysis={analysis({ answer })} finding={f} post={post} onGo={() => {}} />);

  it('shows the whole text with the quote marked at its places, the dates, views and link', () => {
    const page = body(finding({ quoteStart: 7, quoteEnd: 27 }));
    expect(page).toContain('before\n<mark>دیوار باید ساخته شود</mark>\n&lt;b&gt;after&lt;/b&gt;');
    expect(page).toContain('whitespace-pre-wrap');
    expect(page).toContain('1,234 views');
    expect(page).toContain('href="https://t.me/harbour/7"');
    expect(page).toContain('Read from Telegram on');
    expect(count(page, 'stays here')).toBe(1);
  });

  it('names the group and the statements that name the finding', () => {
    const page = body(finding({ quoteStart: 7, quoteEnd: 27 }));
    expect(page).toContain('The wall is needed');
    expect(page).toContain('They want the wall.');
  });

  it('marks the passage of a corrected quote that is unverified, and keeps that apart from verified', () => {
    const page = body(finding({ verified: false, quoteStart: 7, quoteEnd: 27, readerQuote: 'wrong words' }));
    expect(page).toContain('<mark>دیوار باید ساخته شود</mark>');
    expect(page).toContain('>unverified<');
    expect(page).toContain('wrong words');
    expect(page).toContain('The reader changed the wording');
    expect(page).not.toContain('Wording corrected');
    expect(page).not.toContain('The quote isn’t in this text');
  });

  it('marks nothing for an unverified quote and keeps what the reader and model said', () => {
    const page = body(finding({ verified: false, quoteStart: null, quoteEnd: null, values: [{ value: 'unclear', said: 'maybe' }] }));
    expect(page).not.toContain('<mark>');
    expect(page).toContain('maybe');
    expect(body(finding({ quoteStart: 7, quoteEnd: 27, readerQuote: 'wrong words' }))).toContain('wrong words');
  });
});

describe('the columns of the view', () => {
  it('hides and moves them, and knows the original order', () => {
    const none = { order: [], hidden: [] };
    expect(columnsShown(3, none)).toEqual([0, 1, 2]);
    expect(columnsShown(3, moveColumn(3, none, 2, -1))).toEqual([0, 2, 1]);
    expect(columnsShown(3, hideColumn(none, 1, true))).toEqual([0, 2]);
    // What was stored for other columns doesn't break it.
    expect(columnsShown(2, { order: [5, 1], hidden: [9] })).toEqual([1, 0]);
  });
});

describe('the dialog that deletes an analysis', () => {
  it('lists what goes and what stays', () => {
    const page = renderToStaticMarkup(
      <DeletionDialogBody
        deletion={{
          token: 't',
          inUse: null,
          list: { kind: 'analysis', id: 'ana_1', name: 'Q', selections: [], digests: [], analyses: [{ id: 'ana_1', question: 'Q', findings: 12 }], writtenFromIt: 1, otherSelections: 0, posts: 0, runs: [{ id: 'run_1', kind: 'question', createdAt: '2026-01-01T00:00:00.000Z' }] },
        }}
      />,
    );
    expect(page).toContain('12 findings');
    expect(page).toContain('1 analysis was written from its findings. It stays');
    expect(page).toContain('1 run stays');
  });
});

describe('the list of a selection’s questions', () => {
  const summary = (id: string, patch: Record<string, unknown> = {}) => ({ ...analysis({ id }), ...patch });

  it('offers two analyses side by side where there are two, and marks an answer written again', () => {
    const rows = renderToStaticMarkup(<QuestionRows questions={[summary('ana_1'), summary('ana_2', { madeFrom: { id: 'ana_1', createdAt: null, deleted: true } })]} pick />);
    expect(count(rows, 'type="checkbox"')).toBe(2);
    expect(rows).toContain('Tick two to see them side by side');
    expect(count(rows, 'findings taken over')).toBe(1);
    expect(renderToStaticMarkup(<QuestionRows questions={[summary('ana_1')]} pick />)).not.toContain('type="checkbox"');
  });
});
