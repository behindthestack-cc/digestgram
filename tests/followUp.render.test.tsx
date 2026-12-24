import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { QuestionRows } from '../src/client/questions/QuestionList.js';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { QuestionBox, askAddress } from '../src/client/questions/QuestionBox.js';
import { ChooseBar, choiceRequest } from '../src/client/questions/ChooseBar.js';
import { Findings } from '../src/client/questions/Findings.js';
import { bodyOf, draftStart, filledWith, formOfTrial, saveDraft, startingState } from '../src/client/questions/draft.js';
import { StageCountsCard } from '../src/client/collections/StageCountsCard.js';
import { SelectionRow } from '../src/client/collections/SelectionRow.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import { VerdictPills } from '../src/client/posts/VerdictPills.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import { NO_FILTER } from '../src/shared/findingFilter.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { SelectionDetail, SelectionSummary } from '../src/shared/collections.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';

/** What the pages show of what was made from what (#113). */

const analysis = (patch: Partial<AnalysisView> = {}): AnalysisView => ({
  id: 'ana_1',
  selectionId: 'sel_1',
  runId: 'run_1',
  createdAt: '2026-01-02T10:00:00.000Z',
  status: 'finished',
  question: 'Who speaks about the wall?',
  posts: 3,
  postsRead: 3,
  findings: 1,
  unverified: 0,
  corrected: 0,
  postsWithFindings: 1,
  madeFrom: null,
  excluded: 0,
  excludedSince: 0,
  projectId: 'pro_1',
  projectName: 'Harbour',
  collectionId: 'col_1',
  selectionName: null,
  columns: [],
  language: 'English',
  reader: 'test/reader',
  parts: [{ number: 1, posts: 3, state: 'read', error: null }],
  reconciler: 'test/reconciler',
  answer: null,
  costUsd: 0.012,
  reading: { status: 'done', error: null },
  ...patch,
});

const finding = (id: number, postId: number | null, patch: Partial<FindingView> = {}): FindingView => ({
  id,
  number: id,
  part: 1,
  excluded: false,
  excludedReason: null,
  channelId: '5',
  postId,
  quote: 'دیوار باید ساخته شود',
  readerQuote: null,
  quoteStart: 0,
  quoteEnd: 21,
  translation: 'The wall has to be built',
  verified: true,
  reason: null,
  values: [],
  channel: 'Harbour news',
  date: 1_760_000_000,
  url: 'https://t.me/harbour/7',
  ...patch,
});

const count = (text: string, part: string) => text.split(part).length - 1;
const page = (a: AnalysisView, findings: FindingView[] = [finding(1, 7)]) => renderToStaticMarkup(<AnalysisBody analysis={a} findings={findings} />);

describe('the question box', () => {
  it('stands under an analysis that is done and asks nothing by itself', () => {
    const html = page(analysis());
    expect(html).toContain('Ask a follow-up question');
    expect(html).toContain('Nothing is asked yet');
    expect(page(analysis({ status: 'running' }))).not.toContain('Ask a follow-up question');
  });

  it('opens the form of the selection with the question and the result', () => {
    expect(askAddress('sel_1', { kind: 'digest', id: 'dig_1' }, 'چرا؟ & why')).toBe(
      `selection/sel_1/ask?after=digest%3Adig_1&q=${encodeURIComponent('چرا؟ & why').replace(/%20/g, '+')}`,
    );
    expect(renderToStaticMarkup(<QuestionBox selectionId="sel_1" after={{ kind: 'digest', id: 'dig_1' }} />)).toContain('<textarea');
  });
});

const formData: QuestionFormData = {
  defaults: {
    instructions: { reader: 'r', reconciler: 'c' },
    fixed: { reader: 'f', reconciler: { answer: '', group: '', names: '', merge: '', write: '' } },
    models: { reader: 'test/reader', reconciler: 'test/reconciler' },
    partChars: 40000,
    projectLanguage: 'en',
  },
  from: null,
};
const after = { only: { kind: 'digest' as const, id: 'dig_1' }, kind: 'digest' as const, name: 'Harbour week', posts: 3, all: 20 };

describe('the form after a result', () => {
  const form = (data: QuestionFormData, initial = startingState(data, 'Why?')) =>
    renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={data} fromId={null} initial={initial} onAsk={async () => {}} />);

  it('has the question filled in and offers all posts or only the cited ones, with their number once', () => {
    const data = { ...formData, after };
    const html = form(data);
    expect(html).toContain('Why?');
    expect(html).toContain('All 20 posts of the selection');
    expect(html).toContain('Only the 3 posts that');
    expect(html).toContain('Harbour week');
    expect(html).toContain('links to or quotes');
    expect(bodyOf(startingState(data), data).only).toBeUndefined();
    expect(bodyOf({ ...startingState(data), cited: true }, data).only).toEqual(after.only);
  });

  it('keeps the cited posts when an analysis that read only those is asked again', () => {
    const data = { ...formData, after: { ...after, only: { kind: 'repeat' as const, id: 'ana_2' }, kind: 'analysis' as const } };
    expect(bodyOf(startingState(data), data).only).toEqual({ kind: 'repeat', id: 'ana_2' });
  });

  it('offers no choice without a result', () => {
    expect(form(formData)).not.toContain('Which posts are read');
  });
});

describe('an analysis of cited posts', () => {
  const only = { kind: 'analysis' as const, id: 'ana_0', name: 'Who builds the wall?', posts: 3, deleted: false };

  it('says once that only these were read, and links to where the choice came from', () => {
    const html = page(analysis({ only }));
    expect(html).toContain('href="#/analysis/ana_0"');
    expect(html).toContain('Who builds the wall?');
    expect(count(html, '3 posts')).toBe(1);
    expect(html).not.toContain('the selection kept');
  });

  it('says that the origin was deleted and names it', () => {
    const html = page(analysis({ only: { ...only, deleted: true } }));
    expect(html).toContain('was deleted');
    expect(html).toContain('Who builds the wall?');
    expect(html).not.toContain('href="#/analysis/ana_0"');
  });

  it('lists what was made from it, on the page and in the list', () => {
    const a = analysis({ madeFromIt: [{ kind: 'selection', id: 'sel_9', name: 'From findings' }, { kind: 'analysis', id: 'ana_9', name: 'Why?' }] });
    for (const html of [page(a), renderToStaticMarkup(<QuestionRows questions={[a]} />)]) {
      expect(html).toContain('href="#/selection/sel_9"');
      expect(html).toContain('href="#/analysis/ana_9"');
    }
  });
});

describe('choosing findings', () => {
  const findings = [finding(1, 7), finding(2, 7), finding(3, 8, { excluded: true }), finding(4, null, { verified: false, reason: 'not_in_part' })];
  const bar = (marked: number[], filter = NO_FILTER) =>
    renderToStaticMarkup(<ChooseBar findings={findings} marked={new Set(marked)} filter={filter} columns={[]} onChoose={() => {}} onClear={() => {}} />);

  it('gives the number of posts, each once, and what is left out', () => {
    expect(bar([])).toContain('New selection from these findings');
    expect(bar([])).toContain('1 post');
    expect(bar([])).toContain('1 excluded');
    expect(bar([])).toContain('1 finding names no post');
    expect(bar([1, 3])).toContain('2 marked');
    expect(bar([1, 3])).toContain('2 posts');
  });

  it('sends the marked findings, or else the filter', () => {
    expect(choiceRequest(new Set([3, 1]), NO_FILTER)).toEqual({ ids: [3, 1] });
    expect(choiceRequest(new Set(), { ...NO_FILTER, verified: true })).toEqual({ filter: 'v=yes' });
  });

  it('has a mark at every finding', () => {
    expect(count(page(analysis(), [finding(1, 7), finding(2, 8)]), 'aria-label="Mark finding')).toBe(2);
  });
});

const summary = (patch: Partial<SelectionSummary> = {}): SelectionSummary => ({
  id: 'sel_2',
  name: 'From findings: Who?',
  status: 'finished',
  createdAt: '2026-01-02T10:00:00.000Z',
  runId: null,
  stages: { read: 40, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 38, kept: 2 },
  costUsd: 0,
  digests: [],
  fromFindings: {
    selectionId: 'sel_1',
    analysisId: 'ana_1',
    question: 'Who speaks?',
    chosen: 'filtered',
    filter: 'v=yes',
    filterWords: 'verified only',
    findings: 3,
    posts: 2,
    withoutPost: 1,
    excludedLeftOut: 0,
    deleted: false,
  },
  ...patch,
});

describe('a selection chosen from findings', () => {
  const detail: SelectionDetail = {
    ...summary(),
    projectId: 'pro_1',
    projectName: 'Harbour',
    collection: { id: 'col_1', name: null, status: 'finished', createdAt: '2026-01-02T10:00:00.000Z', window: null },
    snapshot: null,
    madeFromDeleted: false,
  };

  it('says where it came from in the list, and costs nothing', () => {
    const html = renderToStaticMarkup(<SelectionRow selection={summary()} offerNew />);
    expect(html).toContain('href="#/analysis/ana_1"');
    expect(html).toContain('Who speaks?');
    expect(html).not.toContain('Jev cost');
    expect(html).not.toContain('New selection from this one');
  });

  it('shows what was chosen, offers no thresholds and gives no warning about them', () => {
    const html = renderToStaticMarkup(<SelectionView selection={detail} />);
    expect(html).toContain('Chosen from findings');
    expect(html).toContain('no thresholds or criteria');
    expect(html).toContain('href="#/selection/sel_1/new"');
    expect(html).not.toContain('href="#/selection/sel_2/new"');
    expect(html).not.toContain('Almost nothing is kept');
    expect(html).toContain('1 finding named no post');
    expect(html).not.toContain('Dropped by Jev');
    expect(html).not.toContain('Jev cost');
  });

  it('says that the analysis was deleted', () => {
    const deleted = { ...detail, fromFindings: { ...detail.fromFindings!, deleted: true } };
    const html = renderToStaticMarkup(<SelectionView selection={deleted} />);
    expect(html).toContain('was deleted');
    expect(html).not.toContain('href="#/analysis/ana_1"');
  });

  it('names the two stages and shows no score on a post', () => {
    const counts = renderToStaticMarkup(<StageCountsCard stages={summary().stages} chosen />);
    expect(counts).toContain('Not among the chosen findings');
    expect(counts).not.toContain('Dropped by');
    const pill = renderToStaticMarkup(<VerdictPills verdict={{ stage: 'kept', reason: null, jev: { relevance: 1, signal: 1, kind: null, keep: true, reason: 'from_findings' } }} />);
    expect(pill).toContain('Chosen from findings');
    expect(pill).not.toContain('1.00');
  });
});

describe('deleting an origin', () => {
  it('mentions what was made from it and stays', () => {
    const html = renderToStaticMarkup(
      <DeletionDialogBody
        deletion={{
          token: 't',
          inUse: null,
          list: {
            kind: 'analysis',
            id: 'ana_1',
            name: 'q',
            selections: [],
            digests: [],
            analyses: [{ id: 'ana_1', question: 'q', findings: 1 }],
            writtenFromIt: 0,
            builtOn: [{ kind: 'selection', id: 'sel_9', name: 'From findings' }],
            otherSelections: 0,
            posts: 0,
            runs: [],
          },
        }}
      />,
    );
    expect(html).toContain('From findings');
    expect(html).toContain('stay');
  });
});

describe('the draft of a follow-up', () => {
  const kept = new Map<string, string>();
  const storage = {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i]!,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };

  it('keeps the choice of posts when a prompt fills the form', () => {
    const state = { ...startingState(formData, 'Why?'), cited: true };
    expect(filledWith(state, startingState(formData)).cited).toBe(true);
  });

  it('leads back to the form its trial was started from', () => {
    vi.stubGlobal('window', { sessionStorage: storage });
    const after = { kind: 'digest', id: 'dig_1' };
    const state = { ...startingState(formData, 'Who | why?'), trial: { id: 'try_1', runId: 'run_9', asked: '' } };
    saveDraft('sel_1', draftStart(null, after, 'Who | why?'), state, formData);
    expect(formOfTrial('sel_1', 'run_9')).toBe(`#/selection/sel_1/ask?${new URLSearchParams({ after: 'digest:dig_1', q: 'Who | why?' })}`);
    vi.unstubAllGlobals();
  });
});

describe('findings that are not stored, as a trial shows them', () => {
  it('offer neither to exclude them nor to open a stored post', () => {
    const page = renderToStaticMarkup(<Findings columns={[]} findings={[finding(1, 7, { url: 'https://t.me/alpha/1' })]} />);
    expect(page).not.toContain('Exclude');
    expect(page).not.toContain('Stored post');
    expect(page).toContain('Telegram');
  });
});
