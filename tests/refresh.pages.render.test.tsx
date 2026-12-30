import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LineBox } from '../src/client/refresh/CollectionLine.js';
import { byLine } from '../src/client/refresh/lines.js';
import { RefreshState } from '../src/client/refresh/RefreshPage.js';
import { RefreshPlan } from '../src/client/refresh/RefreshPlanPage.js';
import { TakenOverNote } from '../src/client/refresh/TakenOverNote.js';
import type { CollectionSummary } from '../src/shared/collections.js';
import type { AnalysisView } from '../src/shared/questions.js';
import type { CollectionLine, RefreshChoice, RefreshPreview, RefreshState as State, RefreshStepView, RefreshView } from '../src/shared/refresh.js';

/** What the pages of a refresh say (#161). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const nothing = () => {};

const preview: RefreshPreview = {
  choice: { channels: 'again', window: 'same' },
  source: 'openrouter',
  selections: [
    {
      id: 'sel_1',
      label: 'Quay',
      byWalk: true,
      why: null,
      comments: { words: 'up to 100 comments of a post' },
      analyses: [
        { id: 'ana_1', kind: 'question', label: 'What is built?', why: null, needsComments: false },
        { id: 'ana_2', kind: 'question', label: 'Who objects?', why: null, needsComments: true },
      ],
    },
    { id: 'sel_2', label: 'Chosen', byWalk: false, why: 'It holds posts chosen from findings, so there are no criteria to apply again.', comments: null, analyses: [] },
  ],
  lines: [
    { kind: 'walk', label: 'Walk', cost: { most: 0.2, expected: 0.03 }, seconds: 90, telegram: 'walks again; the old walk read 12 channels' },
    { kind: 'question', label: 'Question “What is built?”', cost: { most: 0.13, expected: 0.05 }, seconds: null, telegram: '', checkUsd: 0.03 },
  ],
  total: { most: 0.33, expected: 0.08, seconds: 90, untimed: 1 },
  basis: 'The most: as many posts as last time, all of them new.',
  window: { fromMs: 1_790_000_000_000, untilMs: 1_790_600_000_000, perChannel: 1200 },
  missing: [],
  assumed: [],
  blocked: null,
};
const plan = (change: Partial<RefreshPreview> = {}, choice: RefreshChoice = preview.choice) =>
  renderToStaticMarkup(<RefreshPlan id="col_1" preview={{ ...preview, ...change }} choice={choice} onChoice={nothing} busy={false} error={null} onStart={nothing} />);

describe('the page before a refresh', () => {
  it('says on the Claude subscription the tokens of each step and of all, and no price of nothing', () => {
    const tokens = { most: 0, expected: 0, mostTokens: 200_000, expectedTokens: 50_000 };
    const [walk, question] = preview.lines;
    const page = text(plan({ lines: [walk!, { ...question!, cost: tokens, checkUsd: undefined }], total: { ...preview.total, mostTokens: 200_000, expectedTokens: 50_000 } }));
    expect(page).toContain('about 50,000 to 200,000 tokens on your Claude subscription · time unknown');
    expect(page).toContain('In all at most $0.33, expected $0.08 · about 50,000 to 200,000 tokens on your Claude subscription');
    expect(page).not.toContain('free');
    // A step is held back for dollars only.
    expect(page).toContain('Every step after it asks you first if it would cost more dollars than shown, or if its price isn’t known, but not if it takes more tokens.');
    expect(text(plan())).toContain('Every step after it asks you first if it would cost more than shown, or if its price isn’t known.');
  });

  it('says what each step takes, with the price of the check in it, and the sum', () => {
    const page = text(plan());
    expect(page).toContain('at most $0.20, expected $0.03 · about 1m 30s · Telegram: walks again; the old walk read 12 channels');
    expect(page).toContain('at most $0.13, expected $0.05 · with up to $0.03 for the scope check beside it · time unknown');
    expect(page).toContain('In all at most $0.33, expected $0.08');
    expect(page).toContain('for 1 of the steps the time isn’t known');
    expect(page).toContain('The walk pays as it reads. Every step after it asks you first');
    // Not that every day is there: a channel can have more posts than are read.
    expect(page).toContain('of each channel at most the newest 1,200');
  });

  it('says that the questions and digests will wait where the usage stop holds their models, and still starts', () => {
    const held = 'Digestgram stopped asking your Claude subscription, so Claude Haiku 5.5 can’t be asked until 2030-03-17 17:46 UTC';
    const html = plan({ held });
    expect(text(html)).toContain(`${held}. The refresh walks and asks Jev all the same, and stops before the first question or digest until you choose “Go on”.`);
    expect(buttons(html)).toContain('Start the refresh');
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
    expect(text(plan())).not.toContain('Go on');
  });

  it('starts with one click, with everything that can be changed folded', () => {
    const html = plan();
    expect(html.indexOf('Start the refresh')).toBeLessThan(html.indexOf('<details'));
    expect(html).not.toContain('<details open');
    expect(text(html)).not.toContain('aren’t known');
    expect(text(html)).not.toContain('Not all of it can be repeated');
  });

  it('says what a step without a price or cost is', () => {
    const free = { most: 0, expected: 0 };
    const page = text(plan({ lines: [{ ...preview.lines[0]!, cost: free }, { ...preview.lines[1]!, cost: { most: null, expected: null }, checkUsd: undefined }], total: { most: null, expected: null, seconds: 0, untimed: 2 } }));
    expect(page).toContain('free · about');
    expect(page).toContain('price unknown · time unknown');
    expect(page).toContain('In all price unknown');
    expect(page).toContain('How long it takes isn’t known.');
  });

  it('names what isn’t known by where the value now comes from, and folds a long list', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ what: `Setting ${i}`, used: String(i), from: 'the config file as it is now' }));
    const html = plan({ assumed: [{ what: 'Depth', used: '2', from: 'the project as it is now' }, ...many], missing: ['3 channels have no public name.'] });
    expect(text(html)).toContain('1 setting is taken from the project as it is now');
    expect(text(html)).toContain('9 settings are taken from the config file as it is now');
    expect(html.match(/<details open/g)).toHaveLength(1);
    expect(text(html)).toContain('3 channels have no public name.');
  });

  it('ticks all that can be repeated, says why the rest can’t, and never by itself fetches comments', () => {
    const html = plan();
    const boxes = [...html.matchAll(/<input type="checkbox"([^>]*)>/g)].map((m) => m[1]!.includes('checked'));
    // The walk's selection, its question, the one that needs comments, the comments, and the chosen one.
    expect(boxes).toEqual([true, true, false, false, false]);
    expect(text(html)).toContain('It read comments: tick “Fetch the comments again” too.');
    expect(text(html)).toContain('there are no criteria to apply again');
  });
});

describe('the choice of models before a refresh (#182)', () => {
  const sources: NonNullable<RefreshPreview['sources']> = {
    current: { total: { most: 0.33, expected: 0.08 }, otherReader: true },
    original: { models: ['Claude Haiku 5.5 on your Claude subscription'], total: { most: 0.2, expected: 0.05, mostTokens: 200_000, expectedTokens: 50_000 }, why: null },
  };
  const radios = (html: string) => [...html.matchAll(/<input type="radio"([^>]*name="models"[^>]*)>/g)].map((m) => [m[1]!.includes('checked'), m[1]!.includes('disabled')]);

  it('offers both with their amounts, today’s preselected, and says that another reader makes differences', () => {
    const html = plan({ sources });
    expect(radios(html)).toEqual([[true, false], [false, false]]);
    expect(text(html)).toContain('Today’s models, from OpenRouter In all at most $0.33, expected $0.08. Another reader model reads every post of a question again, so some differences come from the model.');
    expect(text(html)).toContain('The original models In all at most $0.20, expected $0.05 · about 50,000 to 200,000 tokens on your Claude subscription. Claude Haiku 5.5 on your Claude subscription.');
    expect(radios(plan({ sources }, { ...preview.choice, models: 'original' }))).toEqual([[false, false], [true, false]]);
  });

  it('shows the original that can’t be had, with why, and doesn’t let it be chosen', () => {
    const why = 'Claude Haiku 5.5 can’t be asked now. Nobody is logged in.';
    const html = plan({ source: 'claude', sources: { current: { ...sources.current, otherReader: false }, original: { ...sources.original, why } } });
    expect(radios(html)).toEqual([[true, false], [false, true]]);
    expect(text(html)).toContain(`Today’s models, on your Claude subscription In all`);
    expect(text(html)).toContain(`Can’t be chosen now: ${why}`);
    expect(text(html)).not.toContain('Another reader model');
  });

  it('is not there where today’s source is that of the results', () => {
    expect(plan()).not.toContain('name="models"');
  });
});

const step = (number: number, state: RefreshStepView['state'], change: Partial<RefreshStepView> = {}): RefreshStepView => ({
  number, kind: 'question', label: `Question “Number ${number}”`, state, runId: null, result: null, error: null, price: null, notes: [], ...change,
});
const page = (state: State, steps: RefreshStepView[], there = true) => {
  const view: RefreshView = { id: 'ref_1', projectId: 'prj_1', projectName: 'Harbour', of: { id: 'col_1', name: null, createdAt: '2026-11-02T10:00:00.000Z', there }, state, choice: preview.choice, steps, createdAt: '2026-11-20T10:00:00.000Z' };
  return renderToStaticMarkup(<RefreshState view={view} error={null} onGoOn={nothing} onCancel={nothing} />);
};
const walkStep = step(1, 'done', { kind: 'walk', label: 'Walk', runId: 'run_1', result: { kind: 'collection', id: 'col_2' } });
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => text(m[1]!).trim());

describe('where a refresh says it starts (#172)', () => {
  const said = (otherSeeds: RefreshPreview['otherSeeds'], choice: RefreshChoice = preview.choice) => text(plan({ otherSeeds }, choice));

  it.each([
    [{ began: 8, today: 5, notToday: 4 }, 'It starts from the 8 seed channels this collection began with, not from the project’s 5 of today.'],
    [{ began: 1, today: 5, notToday: 0 }, 'It starts from the 1 seed channel this collection began with, not from the project’s 5 of today.'],
    [{ began: 5, today: 5, notToday: 2 }, 'It starts from the 5 seed channels this collection began with. 2 of them aren’t among the project’s of today.'],
    [{ began: 1, today: 1, notToday: 1 }, 'It starts from the 1 seed channel this collection began with. 1 of them isn’t among the project’s of today.'],
  ])('with %j', (otherSeeds, sentence) => {
    expect(said(otherSeeds)).toContain(sentence);
  });

  it('says nothing where the channels are the same or unknown, and follows the choice of channels at once', () => {
    const other = { began: 8, today: 5, notToday: 4 };
    expect(said(undefined)).not.toContain('It starts from');
    // The numbers on the page are still those of “Walk again”.
    expect(said(other, { channels: 'same', window: 'same' })).not.toContain('It starts from');
    expect(text(plan({ otherSeeds: other, choice: { channels: 'same', window: 'same' } }, preview.choice))).toContain('It starts from the 8 seed channels');
  });
});

describe('the page of a refresh', () => {
  it('that goes on has a way to cancel, and links what is there already', () => {
    const html = page('running', [walkStep, step(2, 'running'), step(3, 'waiting')]);
    expect(buttons(html)).toEqual(['Cancel']);
    expect(html).toContain('href="#/collection/col_2"');
    expect(html).toContain('href="#/run/run_1"');
    expect(html).not.toContain('Open the new collection');
  });

  it('that asks says both prices, or which of them nobody knows', () => {
    const asks = (price: NonNullable<RefreshStepView['price']>) => page('asking', [walkStep, step(2, 'asking', { price })]);
    const dearer = asks({ shownUsd: 0.2, nowUsd: 0.3, nowHighUsd: 0.5 });
    expect(text(dearer)).toContain('said at most $0.20. Now it is at most $0.50');
    expect(buttons(dearer)).toEqual(['Go on', 'Cancel the step']);
    expect(text(asks({ shownUsd: 0.0021, nowUsd: 0.003, nowHighUsd: 0.0034 }))).toContain('said at most $0.0021. Now it is at most $0.0034');
    expect(text(asks({ shownUsd: null, nowUsd: 0.3, nowHighUsd: 0.5 }))).toContain('wasn’t known before the start. Now it is: at most $0.50');
    expect(text(asks({ shownUsd: 0.2, nowUsd: null, nowHighUsd: null }))).toContain('What it costs isn’t known');
  });

  it('that stopped offers to walk again or to take the collection only where a walk broke off', () => {
    const broke = page('stopped', [step(1, 'failed', { kind: 'walk', label: 'Walk', runId: 'run_1', error: 'Telegram hung up.', walkBrokeOff: true })]);
    expect(buttons(broke)).toEqual(['Walk again', 'Go on with the incomplete collection']);
    expect(text(broke)).toContain('Telegram hung up.');
    expect(buttons(page('stopped', [step(1, 'failed', { kind: 'walk', label: 'Walk', error: 'Telegram is not connected.' })]))).toEqual(['Go on']);
    expect(text(page('stopped', [walkStep, step(2, 'waiting')]))).toContain('the server stopped before it');
    expect(text(page('stopped', [walkStep, step(2, 'cancelled')]))).toContain('This step was cancelled.');
  });

  it('that is done leads to the new collection, and names an old one that is gone without a link', () => {
    const html = page('done', [walkStep], false);
    expect(html).toContain('Open the new collection');
    // The way back says the project's name, as the other pages do.
    expect(html).toMatch(/href="#\/project\/prj_1"[^>]*>Harbour</);
    expect(text(html)).toContain('since deleted');
    expect(html).not.toContain('href="#/collection/col_1"');
    expect(buttons(html)).toEqual([]);
  });
});

describe('a line of refreshes', () => {
  const box = (line: Partial<CollectionLine>, beingMade = false) => renderToStaticMarkup(<LineBox collectionId="col_3" beingMade={beingMade} line={{ of: null, next: [], refreshes: [], ...line }} />);
  const of = { id: 'col_2', name: null, createdAt: '2026-11-02T10:00:00.000Z' };

  it('leads both ways on a collection’s page, past one that was deleted', () => {
    expect(box({ of: { ...of, there: true } })).toContain('href="#/collection/col_2"');
    const gone = box({ of: { ...of, there: false, nearest: 'col_1' }, next: ['col_4', 'col_5'] });
    expect(gone).not.toContain('href="#/collection/col_2"');
    expect(gone).toContain('href="#/collection/col_1"');
    expect(text(gone)).toContain('Refresh 2 of this collection');
  });

  it('says that a refresh is under way, and offers none of a collection that is being made', () => {
    expect(text(box({ refreshes: [{ id: 'ref_1', state: 'asking', createdAt: '' }] }))).toContain('A refresh waits for your answer');
    expect(buttons(box({}))).toEqual(['Refresh']);
    expect(buttons(box({}, true))).toEqual([]);
  });

  it('stands together on the project’s page, by its newest', () => {
    const c = (id: string, day: number, refreshOf?: string) => ({ id, createdAt: `2026-11-${String(day).padStart(2, '0')}T00:00:00.000Z`, ...(refreshOf ? { refreshOf } : {}) }) as CollectionSummary;
    const listed = byLine([c('other', 5), c('a3', 9, 'a2'), c('a2', 4, 'a1'), c('a1', 1), c('lone', 7, 'deleted')]);
    expect(listed.map((x) => [x.collection.id, x.inLine])).toEqual([['a3', true], ['a2', true], ['a1', true], ['lone', false], ['other', false]]);
  });
});

it('says of an analysis from which reading its findings are, and what stayed excluded', () => {
  const note = text(renderToStaticMarkup(<TakenOverNote analysis={{ takenOver: [{ posts: 8, from: 'the collection of 2026-11-02', readAt: '2026-11-02T10:00:00.000Z' }], excluded: 2 } as unknown as AnalysisView} />));
  expect(note).toContain('The findings of 8 posts were taken over from the collection of 2026-11-02, read on 2026-11-02');
  expect(note).toContain('2 findings stay excluded by hand');
});
