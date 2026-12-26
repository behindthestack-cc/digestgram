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
import type { DeletionList } from '../src/shared/deletion.js';
import { NO_FILTER } from '../src/shared/findingFilter.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { SelectionDetail, SelectionSummary } from '../src/shared/collections.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';
import { SearchResult } from '../src/client/posts/SearchResult.js';
import { PostFilters } from '../src/client/posts/PostFilters.js';
import { CompareView } from '../src/client/pages/Compare.js';
import { digestDeletionWords } from '../src/client/digests/deletionWords.js';
import { shortened } from '../src/shared/words.js';
import { recorded, type SelectionSnapshot } from '../src/server/snapshot.js';
import type { FilterCounts } from '../src/shared/postPages.js';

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
  origins: undefined,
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
  dayMarks: undefined,
  origins: undefined,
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
    fixed: { reader: 'f', reconciler: { group: '', names: '', merge: '', check: 'c', write: '' } },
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

  it('offers no empty choice where the result cites no post, and sends none', () => {
    const data = { ...formData, after: { ...after, posts: 0 } };
    const html = form(data);
    expect(html).toContain('cites none of the posts');
    expect(html).not.toContain('type="radio"');
    expect(bodyOf({ ...startingState(data), cited: true }, data).only).toBeUndefined();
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

  it('claims nothing about reading while it still reads, and leaves no empty sentence when nothing was found', () => {
    const running = page(analysis({ only, status: 'running', postsRead: 0, findings: 0 }), []);
    expect(running).not.toContain('were read');
    const answer = { sections: [], groups: [], names: [], model: null, writtenAt: '2026-01-02T10:00:00.000Z', costUsd: 0 };
    const nothing = page(analysis({ only, findings: 0, postsWithFindings: 0, answer }), []);
    expect(nothing).toContain('All the cited posts were read.');
    expect(nothing).not.toMatch(/<p[^>]*><\/p>/);
  });

  it('says in the list whose posts were read, also when that result is gone', () => {
    const row = (deleted: boolean) => renderToStaticMarkup(<QuestionRows questions={[analysis({ only: { ...only, deleted } })]} />);
    expect(row(false)).toContain('href="#/analysis/ana_0"');
    expect(row(true)).toContain('was deleted');
    expect(row(true)).toContain('Who builds the wall?');
  });

  it('shortens long questions where they name something else', () => {
    const long = 'چه کسی دیوار را می‌سازد؟ '.repeat(80);
    const a = analysis({ only: { ...only, name: long }, madeFromIt: [{ kind: 'analysis', id: 'ana_9', name: long }] });
    for (const html of [page(a), renderToStaticMarkup(<QuestionRows questions={[a]} />)]) expect(html.split('چه کسی').length - 1).toBeLessThan(12);
    expect(shortened('🧱🧱🧱🧱', 3)).toBe('🧱🧱🧱…');
    expect(shortened('two\nlines', 20)).toBe('two lines');
  });

  it('says that the first result was deleted and names it', () => {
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

  it('says how many of the marked ones the filter hides, and takes them', () => {
    expect(bar([1, 3], { ...NO_FILTER, excluded: false })).toContain('1 of them hidden by the filter');
    expect(bar([1, 3], { ...NO_FILTER, excluded: false })).toContain('2 posts');
    expect(bar([1, 3])).not.toContain('hidden');
  });

  it('doesn’t blame findings for naming no post when there are none, or only excluded ones', () => {
    expect(bar([], { ...NO_FILTER, q: 'nowhere' })).toBe('');
    const none = renderToStaticMarkup(
      <ChooseBar findings={[finding(3, 8, { excluded: true })]} marked={new Set()} filter={NO_FILTER} columns={[]} onChoose={() => {}} onClear={() => {}} />,
    );
    expect(none).toContain('1 excluded finding is left out');
    expect(none).not.toContain('name no post');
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

  it('says nothing about criteria that it never had, and once where its selection is gone', () => {
    const html = renderToStaticMarkup(<SelectionView selection={{ ...detail, madeFromDeleted: true, fromFindings: { ...detail.fromFindings!, deleted: true } }} />);
    expect(html).not.toContain('met its criteria');
    expect(count(html, 'selection the findings came from was deleted')).toBe(1);
    expect(html).not.toContain('made from a selection that was deleted');
  });

  it('still warns that the collection is incomplete', () => {
    const html = renderToStaticMarkup(<SelectionView selection={{ ...detail, collection: { ...detail.collection, status: 'incomplete' } }} />);
    expect(html).toContain('The collection is incomplete');
    expect(html).not.toContain('Almost nothing is kept');
  });

  it('gives a search no reasons for drops, and the two groups only once', () => {
    const stages = { read: 5, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 3, kept: 2 };
    const reasons = [
      { reason: 'not_in_findings', count: 3 },
      { reason: 'from_findings', count: 2 },
    ];
    const counts = { stages, reasons, channels: [], matching: { stages, reasons } } as FilterCounts;
    const result = renderToStaticMarkup(<SearchResult total={5} counts={counts} chosen />);
    expect(result).toContain('2 chosen from findings · 3 not among them');
    expect(result).not.toContain('dropped');
    const filters = renderToStaticMarkup(<PostFilters filter={{}} counts={counts} chosen onChange={() => {}} />);
    expect(count(filters, 'Not among the chosen findings')).toBe(1);
  });

  it('is compared by its posts only: there is nothing that was asked differently', () => {
    const snapshot = { criteria: {}, thresholds: {}, prefilter: {}, jev: {}, startedFrom: recorded(detail.fromFindings) } as unknown as SelectionSnapshot;
    const side = (id: string, s: SelectionSnapshot | null) => ({ id, name: id, status: 'finished' as const, createdAt: '2026-01-02T10:00:00.000Z', runId: null, snapshot: s });
    const compared = (first: SelectionSnapshot | null) =>
      renderToStaticMarkup(
        <CompareView
          comparison={{
            projectId: 'p', projectName: 'Harbour', collectionId: 'c', first: side('sel_1', first), second: side('sel_2', snapshot),
            groups: { read: 9, both: 0, onlyFirst: 4, onlySecond: 2, withoutAnswer: 0, neither: 3 },
            fields: [{ key: 'thresholds.minSignal', first: recorded(0.3), second: { origin: 'unknown' }, status: 'unknown' }],
          }}
        />,
      );
    expect(compared(null)).toContain('The second selection was chosen from findings');
    expect(compared(null)).not.toContain('didn’t record');
    expect(compared(null)).not.toContain('Both filtered');
    expect(compared(null)).not.toContain('is below');
    expect(count(compared(snapshot), 'chosen from findings')).toBe(1);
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

describe('deleting a selection', () => {
  const words = (patch: Partial<DeletionList>) =>
    renderToStaticMarkup(
      <DeletionDialogBody
        deletion={{
          token: 't',
          inUse: null,
          list: { kind: 'selection', id: 'sel_1', name: null, selections: [], digests: [], otherSelections: 1, posts: 0, runs: [], ...patch },
        }}
      />,
    );

  it('warns when only selections chosen from findings stay', () => {
    expect(words({ onlyChosenStay: true })).toContain('can’t be filtered again');
    expect(words({})).not.toContain('can’t be filtered again');
  });

  it('says nothing of Jev’s answers for one that was chosen from findings', () => {
    expect(words({ chosenFromFindings: true })).not.toContain('Jev');
    expect(words({})).toContain('Jev');
  });
});

describe('deleting a digest', () => {
  it('names how many questions on its cited posts stay', () => {
    const asked = { kind: 'analysis' as const, id: 'ana_1', name: 'Why?' };
    expect(digestDeletionWords('Delete it?', [])).toBe('Delete it?');
    expect(digestDeletionWords('Delete it?', [asked])).toContain('1 question asked on the posts it cites stays');
    expect(digestDeletionWords('Delete it?', [asked, asked])).toContain('2 questions asked on the posts it cites stay,');
  });
});

describe('deleting an analysis', () => {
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
