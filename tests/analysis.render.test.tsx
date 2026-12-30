import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import * as newsOfPage from '../src/client/findingNews/useNews.js';
import { incompleteWarning } from '../src/shared/selectionWarnings.js';
import { ANSWER_TRANSLATION_NOTE, FINDINGS_TRANSLATION_NOTE } from '../src/shared/translationNote.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { RunSummary } from '../src/shared/types.js';

/** What the page of a question shows (#104). */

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

const html = (a: AnalysisView, findings: FindingView[]) => renderToStaticMarkup(<AnalysisBody analysis={a} findings={findings} />);
const count = (text: string, part: string) => text.split(part).length - 1;

describe('the page of a question', () => {
  it.each([
    ['OpenRouter', { costUsd: 0.012 }, '· cost $0.01'],
    ['the Claude subscription', { costUsd: 0, subscriptionTokens: 152000 }, '· cost 152,000 tokens on your Claude subscription'],
    ['both sources', { costUsd: 0.012, subscriptionTokens: 152000 }, '· cost $0.01 · 152,000 tokens on your Claude subscription'],
  ])('says what an analysis on %s cost, and names its models with their source', (_source, cost: { costUsd: number; subscriptionTokens?: number }, words) => {
    const onClaude = cost.subscriptionTokens ? { reader: 'claude-subscription/claude-haiku-5-5' } : {};
    const run = { status: 'done', stats: {} } as unknown as RunSummary;
    // The estimate counts dollars alone, which are none where every request was on the subscription.
    const estimate = { costUsd: cost.costUsd };
    const page = renderToStaticMarkup(<AnalysisBody analysis={analysis({ ...cost, ...onClaude, estimate })} findings={[]} run={run} />);
    expect(page).toContain(words);
    expect(page).not.toContain('$0.00');
    expect(page).toContain(cost.subscriptionTokens ? 'Claude Haiku 5.5 on your Claude subscription' : 'test/reader');
    expect(page).not.toContain('claude-subscription/');
  });

  it('says once how much of its findings the answer rests on, and nothing where it rests on all', () => {
    const written = (from?: number) => ({
      sections: [{ title: '', statements: [{ text: 'a', findings: [1, 2], takenOut: 0 }, { text: 'b', findings: [2], takenOut: 0 }] }],
      groups: [],
      names: [],
      model: 'test/reconciler',
      writtenAt: '2026-01-02T10:05:00.000Z',
      costUsd: 0.01,
      from,
    });
    const page = html(analysis({ answer: written(191) }), [finding()]);
    expect(count(page, 'This answer rests on 2 of 191 findings; the table has them all.')).toBe(1);
    for (const from of [2, undefined]) expect(html(analysis({ answer: written(from) }), [finding()])).not.toContain('rests on');
  });

  it('says once that not all findings could be compared, only where that is so', () => {
    const said = 'Not all findings could be compared with each other, so the same statement or name may stand here twice.';
    const written = (uncompared?: true) => ({ sections: [], groups: [], names: [], model: 'test/reconciler', writtenAt: '2026-01-02T10:05:00.000Z', costUsd: 0.01, uncompared });
    expect(count(html(analysis({ answer: written(true) }), [finding()]), said)).toBe(1);
    expect(html(analysis({ answer: written() }), [finding()])).not.toContain('could be compared');
  });

  it('says at the answer, once, that converted dates can be wrong, only where the question has days in it', () => {
    const answer = { sections: [{ title: '', statements: [{ text: 'a', findings: [1], takenOut: 0 }] }], groups: [], names: [], model: 'test/reconciler', writtenAt: '2026-01-02T10:05:00.000Z', costUsd: 0.01 };
    const dated = html(analysis({ answer }), [finding({ values: [{ value: '2026-03-04, evening' }] })]);
    expect(count(dated, ANSWER_TRANSLATION_NOTE)).toBe(1);
    expect(dated.indexOf(ANSWER_TRANSLATION_NOTE)).toBeLessThan(dated.indexOf('statement-0-0'));
    // Translations alone: the table says it, the answer doesn't.
    const translated = html(analysis({ answer }), [finding()]);
    expect([count(translated, ANSWER_TRANSLATION_NOTE), count(translated, FINDINGS_TRANSLATION_NOTE)]).toEqual([0, 1]);
  });

  it('says that every post was read, and marks an unverified finding with one explanation', () => {
    const page = html(analysis(), [finding(), finding({ id: 2, verified: false, reason: 'not_in_post', values: [{ value: 'unclear', said: 'maybe' }] })]);
    expect(page).toContain('All 40 posts the selection kept were read. 2 of them gave findings (2 findings).');
    expect(page).not.toContain('read</p><ul');
    expect(count(page, '>unverified<')).toBe(1);
    expect(count(page, 'marked “unverified”')).toBe(1);
    expect(page).toContain('The reader said “<bdi>maybe</bdi>”');
    expect(page).toContain('href="https://t.me/harbour/7"');
    expect(page).toContain('Translation');
    expect(page).toContain('<blockquote dir="auto"');
  });

  it('marks a corrected quote and says, when the mark is opened, what the reader wrote', () => {
    const page = html(analysis({ unverified: 0, corrected: 1 }), [finding({ readerQuote: 'دیوار باید ساخت شود <b>' }), finding({ id: 2 })]);
    expect(count(page, 'wording corrected')).toBe(1);
    expect(count(page, 'These are the post’s own words.')).toBe(1);
    expect(page).toContain('دیوار باید ساخت شود &lt;b&gt;');
    expect(page).toContain('<details');
    expect(page).not.toContain('<details open');
    expect(page).not.toContain('Don’t rely');
  });

  it('shows the post’s words for a changed wording, unverified, with the reason once and what the reader wrote', () => {
    const page = html(analysis({ unverified: 1 }), [finding({ verified: false, reason: 'wording_differs', readerQuote: 'دیوار باید ساخته نشود <b>' })]);
    expect(count(page, '>unverified<')).toBe(1);
    expect(count(page, 'The reader changed the wording, so its answers may rest on the wrong words')).toBe(1);
    expect(count(page, 'wording corrected')).toBe(0);
    expect(count(page, 'These are the post’s own words.')).toBe(1);
    expect(page).toContain('دیوار باید ساخته نشود &lt;b&gt;');
    expect(page).not.toContain('<details open');
    // The note above the table is true of this kind too.
    expect(page).not.toContain('the quote isn’t in the post');
  });

  it('says before anything that was found how many posts weren’t read, and why', () => {
    const page = html(
      analysis({
        status: 'incomplete',
        postsRead: 10,
        parts: [
          { number: 1, posts: 10, state: 'read', error: null },
          { number: 2, posts: 20, state: 'failed', error: 'No answer came from OpenRouter.' },
          { number: 3, posts: 10, state: 'not_reached', error: null },
        ],
        unverified: 0,
      }),
      [finding()],
    );
    expect(page.indexOf('30 of 40 posts weren’t read')).toBeGreaterThan(0);
    expect(page.indexOf('30 of 40 posts weren’t read')).toBeLessThan(page.indexOf('gave findings'));
    expect(page).toContain('20 posts: No answer came from OpenRouter.');
    expect(page).toContain('10 posts: Their turn didn’t come.');
    expect(page).not.toContain('All ');
    expect(page).toContain('2 of the 10 posts read gave findings');
    expect(page).not.toContain('unverified');
  });

  it('says what it is when nothing was found, and claims it only of the posts that were read', () => {
    const nothing = { findings: 0, unverified: 0, postsWithFindings: 0 };
    const all = html(analysis(nothing), []);
    expect(all).toContain('All 40 posts the selection kept were read. Nothing about this question was found in them.');
    expect(all).not.toContain('<table');
    const some = html(
      analysis({
        ...nothing,
        status: 'incomplete',
        postsRead: 1,
        parts: [
          { number: 1, posts: 1, state: 'read', error: null },
          { number: 2, posts: 39, state: 'failed', error: 'No answer came from OpenRouter.' },
        ],
      }),
      [],
    );
    expect(some).toContain('39 of 40 posts weren’t read');
    expect(some).toContain('Nothing about this question was found in the 1 post that was read.');
  });

  it('has a sentence for findings of which none is from a post the reader was given', () => {
    const page = html(analysis({ findings: 1, unverified: 1, postsWithFindings: 0 }), [
      finding({ postId: null, verified: false, reason: 'not_in_part', channel: null, date: null, url: null }),
    ]);
    expect(page).toContain('1 finding, but none from a post the reader was given.');
    expect(page).toContain('The reader named a post it wasn’t given.');
  });

  it('shows a quote once that needed no translation', () => {
    const page = html(analysis(), [finding({ quote: 'The wall stands', translation: 'The wall stands' })]);
    expect(count(page, 'The wall stands')).toBe(1);
    expect(page).not.toContain('Translation');
  });

  it('shows what a post and a model wrote as text, never as markup', () => {
    const page = html(analysis(), [finding({ quote: '<img src=x onerror=alert(1)>', translation: '<script>x</script>' })]);
    expect(page).not.toContain('<img');
    expect(page).not.toContain('<script');
  });

  it('offers to cancel only while it reads', () => {
    const running = html(analysis({ status: 'running', postsRead: 10, parts: [{ number: 1, posts: 40, state: 'not_reached', error: null }] }), []);
    expect(running).toContain('Reading: 10 of 40 posts read so far.');
    expect(running).toContain('Cancel');
    expect(running).not.toContain('weren’t read');
    expect(html(analysis(), [finding()])).not.toContain('Cancel');
  });
});

describe('what a deletion takes', () => {
  it('names the questions and their findings', () => {
    const page = renderToStaticMarkup(
      <DeletionDialogBody
        deletion={{
          token: 't',
          inUse: null,
          list: { kind: 'selection', id: 'sel_1', name: null, posts: 0, collections: 0, selections: [], digests: [], runs: [], otherSelections: 1, analyses: [{ id: 'ana_1', question: 'Who speaks?', findings: 3 }] },
        } as never}
      />,
    );
    expect(page).toContain('<bdi>Who speaks?</bdi> (3 findings)');
  });
});

const written = (patch: Partial<NonNullable<AnalysisView['answer']>> = {}): NonNullable<AnalysisView['answer']> => ({
  model: 'test/reconciler',
  writtenAt: '2026-01-02T10:05:00.000Z',
  costUsd: 0.002,
  sections: [
    {
      title: 'Positions',
      statements: [
        { text: 'The wall is wanted.', findings: [1, 2], takenOut: 0 },
        { text: 'See <img src=x onerror=alert(1)> [here](https://evil.example) **now**', findings: [], takenOut: 0 },
        { text: 'دیوار لازم است', findings: [2], takenOut: 1 },
      ],
    },
  ],
  groups: [
    { text: 'Raise it', findings: [1, 2], channels: 5, copying: 4, texts: 2, forwards: 2 },
    { text: 'Alone', findings: [3], channels: 1, copying: 0, texts: 1, forwards: 0 },
  ],
  names: [{ column: 'Who', value: 'the council', shownAs: 'Harbour Council' }],
  ...patch,
});

const three = [1, 2, 3].map((n) => finding({ id: n, number: n, postId: n, channelId: String(n), values: [{ value: n === 1 ? 'for' : 'against' }, { value: 'the council' }] }));
const columns: AnalysisView['columns'] = [
  { name: 'Side', description: '', type: 'list', values: ['for', 'against', 'unclear'] },
  { name: 'Who', description: '', type: 'text', values: [] },
];

describe('the written answer on the page', () => {
  const page = html(analysis({ columns, findings: 3, unverified: 0, answer: written() }), three);

  it('stands above the table, with a link to each finding it names', () => {
    expect(page.indexOf('The wall is wanted.')).toBeLessThan(page.indexOf('<table'));
    expect(page).toContain('href="#/analysis/ana_1/2"');
    expect(page).toContain('id="finding-2"');
  });

  it('shows the model’s text as text, in the direction of its letters where the answer isn’t in its language', () => {
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt; [here](https://evil.example) **now**');
    expect(page).not.toContain('<img');
    expect(page).not.toContain('href="https://evil.example');
    expect(page).toMatch(/<div dir="rtl"[^>]*>(<[^>]+>)?دیوار لازم است/);
  });

  it('marks what has no finding or had one taken out, and explains the marks once', () => {
    expect(count(page, '>no finding named<')).toBe(1);
    expect(count(page, '>a finding taken out<')).toBe(1);
    expect(count(page, 'Don’t rely on a marked statement')).toBe(1);
    expect(html(analysis({ answer: written({ sections: [{ title: '', statements: [{ text: 'Fine', findings: [1], takenOut: 0 }] }], groups: [] }) }), three)).not.toContain('marked statement');
  });

  it('shows how many say the same, copies and forwards apart, only for more than one finding', () => {
    expect(page).toContain('5 channels, 4 of them the same text');
    expect(page).toContain('2 forwarded posts');
    expect(page).not.toContain('>Alone<');
    expect(count(page, 'where a forward came from isn’t stored')).toBe(1);
  });

  it('shows with a group who says it: the values its findings have, each pair once', () => {
    const groups = [{ text: 'We will not bow our heads', findings: [1, 2], channels: 2, copying: 0, texts: 2, forwards: 0, values: [{ column: 'Who', values: ['Anna', '<b>Boris</b>'] }] }];
    const shown = html(analysis({ columns, answer: written({ groups }) }), three);
    expect(shown).toContain('We will not bow our heads');
    expect(shown).toMatch(/Who: <bdi[^>]*>Anna, &lt;b&gt;Boris&lt;\/b&gt;<\/bdi>/);
  });

  it('says in words that hold how channels copy one another', () => {
    const told = (channels: number, copying: number, texts: number) =>
      html(analysis({ columns, answer: written({ groups: [{ text: 'G', findings: [1, 2], channels, copying, texts, forwards: 0 }] }) }), three);
    expect(told(3, 0, 3)).toContain('>3 channels · <');
    expect(told(3, 3, 1)).toContain('3 channels, all with the same text');
    expect(told(4, 4, 2)).toContain('4 channels, all copying one another');
    expect(told(5, 4, 3)).toContain('5 channels, 4 of them copying one another');
  });

  it('says what becomes of a request on its way when writing is cancelled', () => {
    const run = { status: 'running', phase: 'reconcile', error: null, stats: {} } as unknown as RunSummary;
    const stopping = renderToStaticMarkup(<AnalysisBody analysis={analysis({ status: 'running' })} findings={three} run={run} cancelling />);
    expect(stopping).toContain('If the one on its way is the last, its answer is kept');
  });

  it('shows a unified name beside the original, which stays', () => {
    expect(page).toContain('the council');
    expect(page).toContain('same as <bdi dir="ltr">Harbour Council</bdi>');
  });

  it('counts the values of the fixed columns from the verified findings that aren’t excluded', () => {
    const counted = html(analysis({ columns, findings: 4, answer: written() }), [
      ...three,
      finding({ id: 4, number: 4, verified: false, values: [{ value: 'for' }, { value: 'x' }] }),
    ]);
    expect(counted).toContain('<bdi>for</bdi></dt><dd>1 finding</dd>');
    expect(counted).toContain('<bdi>against</bdi></dt><dd>2 findings</dd>');
  });

  it('counts the names as the answer puts their spellings together', () => {
    expect(page).toContain('Who, spellings put together by the model');
    expect(page).toContain('<bdi dir="ltr">Harbour Council</bdi></dt><dd>3 findings</dd>');
  });

  it('says that the answer is missing and offers to write it, apart from parts that weren’t read', () => {
    const run = { status: 'failed', error: 'The answer couldn’t be written. No answer came.', stats: {} } as unknown as RunSummary;
    const missing = renderToStaticMarkup(<AnalysisBody analysis={analysis({ status: 'incomplete', answer: null })} findings={three} run={run} />);
    expect(count(missing, 'No answer came.')).toBe(1);
    expect(missing).not.toContain('couldn’t be written');
    expect(missing).toContain('The answer isn’t written');
    expect(missing).toContain('Write the answer');
    expect(missing).not.toContain('weren’t read');
    const running = html(analysis({ status: 'running', answer: null }), three);
    expect(running).not.toContain('Write the answer');
  });

  it('says that nothing was found when there is no verified finding, and where not everything was read', () => {
    const none = written({ model: null, sections: [], groups: [], names: [] });
    const empty = html(analysis({ findings: 0, unverified: 0, postsWithFindings: 0, answer: none }), []);
    expect(count(empty, 'The readers found nothing about this question.')).toBe(1);
    expect(empty).toContain('All 40 posts the selection kept were read.');
    expect(empty).not.toContain('Nothing about this question was found');
    const unverified = html(analysis({ findings: 1, unverified: 1, answer: none }), [finding({ verified: false })]);
    expect(unverified).toContain('The readers found nothing about this question that could be checked.');
    const parts: AnalysisView['parts'] = [{ number: 1, posts: 30, state: 'read', error: null }, { number: 2, posts: 10, state: 'failed', error: 'No answer came.' }];
    expect(html(analysis({ postsRead: 30, parts, findings: 0, unverified: 0, postsWithFindings: 0, answer: none }), [])).toContain(
      'The readers found nothing about this question in the posts that were read.',
    );
    expect(unverified).toContain('1 finding is marked “unverified”');
  });
});

describe('a question with parts that weren’t read', () => {
  const missing = (patch: Partial<AnalysisView> = {}) =>
    analysis({
      status: 'incomplete',
      postsRead: 15,
      parts: [
        { number: 1, posts: 10, state: 'read', error: null },
        { number: 2, posts: 20, state: 'failed', unread: [{ posts: 15, error: 'No answer came from OpenRouter.' }], halves: true, error: 'No answer came from OpenRouter.' },
        { number: 3, posts: 10, state: 'not_reached', error: null },
      ],
      ...patch,
    });

  it('says how many posts in how many parts, offers to read them and what that costs', () => {
    const page = renderToStaticMarkup(<AnalysisBody analysis={missing()} findings={[]} readingCost={{ costUsd: 0.04, costHighUsd: 0.04 }} />);
    expect(page).toContain('25 of 40 posts weren’t read, in 2 parts');
    expect(page).toContain('Read the missing parts');
    expect(page).toContain('are read in halves');
    expect(page).toContain('Read the missing parts · about $0.04');
    expect(page.indexOf('weren’t read')).toBeLessThan(page.indexOf('Read by the model'));
  });

  it('says on the Claude subscription the tokens of reading them', () => {
    const page = renderToStaticMarkup(<AnalysisBody analysis={missing()} findings={[]} readingCost={{ costUsd: 0, costHighUsd: 0, tokens: 9_000, tokensHigh: 9_000 }} />);
    expect(page).toContain('Read the missing parts · about 9,000 tokens on your Claude subscription');
  });

  it('offers to ask anew when the reader model is gone', () => {
    const page = html(missing({ readerRefused: true }), []);
    expect(page).toContain('href="#/selection/sel_1/ask?from=ana_1"');
    expect(page).toContain('choose “Ask again with changes” above');
    expect(page).toContain('the model is under “More”');
    // On the subscription the form only names the model: it is chosen in Settings.
    const onClaude = html(missing({ readerRefused: true, reader: 'claude-subscription/claude-haiku-5-5' }), []);
    expect(onClaude).toContain('choose one in Settings, then “Ask again with changes” above');
    expect(onClaude).not.toContain('“More”');
  });

  it('counts each half with its own reason, and while the other half is being read only the one that failed', () => {
    const halves = (error: string | null) =>
      missing({
        postsRead: 30,
        parts: [
          { number: 1, posts: 30, state: 'read', error: null },
          { number: 2, posts: 10, state: 'failed', unread: [{ posts: 4, error: 'The first reason.' }, { posts: 6, error }], error: 'The first reason.' },
        ],
      });
    const page = html(halves('The second reason.'), []);
    expect(page).toContain('10 of 40 posts weren’t read, in 1 part');
    expect(page).toContain('4 posts: The first reason.');
    expect(page).toContain('6 posts: The second reason.');
    expect(html({ ...halves(null), status: 'running' }, [])).toContain('4 of 40 posts weren’t read');
  });

  it('says that the answer about a post alone may be too long again', () => {
    const page = html(missing({ parts: [{ number: 1, posts: 1, state: 'failed', single: true, error: 'The answer was too long.' }] }), []);
    expect(page).toContain('The answer about a single post was too long as well');
    expect(page).toContain('Read the missing parts');
  });

  it('offers nothing while the parts are being read', () => {
    expect(html(missing({ status: 'running' }), [])).not.toContain('Read the missing parts');
  });
});

describe('the translations', () => {
  const note = 'Translations and converted dates are made by the model and can be wrong; a verified quote is what the post says.';

  it('are said once, above the table, to be the model’s', () => {
    const page = html(analysis(), [finding(), finding({ id: 2, number: 2 })]);
    expect(count(page, note)).toBe(1);
    expect(page.indexOf(note)).toBeLessThan(page.indexOf('<table'));
  });

  it('are spoken of, with converted dates, where a value begins with a day', () => {
    const dated = finding({ translation: finding().quote, values: [{ value: '2031-03-04 (دیروز)' }] });
    expect(count(html(analysis(), [dated]), note)).toBe(1);
  });

  it('are not spoken of where there is none', () => {
    expect(html(analysis({ findings: 0 }), [])).not.toContain(note);
    expect(html(analysis(), [finding({ translation: finding().quote })])).not.toContain(note);
  });
});

describe('the warnings on the page of a question', () => {
  it('says once that many findings are unverified, and what to try', () => {
    const page = html(analysis({ findings: 20, unverified: 8 }), [finding()]);
    expect(count(page, 'Many findings are unverified')).toBe(1);
    expect(page).toContain('8 of 20 findings are marked');
    expect(count(page, 'Don’t rely on a marked finding.')).toBe(1);
  });

  it('keeps the plain sentence for a usual share', () => {
    const page = html(analysis({ findings: 100, unverified: 6 }), [finding()]);
    expect(page).not.toContain('Many findings are unverified');
    expect(page).toContain('6 findings are marked');
  });

  it('says before anything that was found that posts may be missing, with a way to the selection', () => {
    const gap = incompleteWarning({ status: 'finished', stages: { read: 100, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 50, kept: 50 } }, 'incomplete');
    const page = renderToStaticMarkup(<AnalysisBody analysis={analysis()} findings={[finding()]} gap={gap} />);
    expect(count(page, 'Posts may be missing from this result')).toBe(1);
    expect(page).toContain('href="#/selection/sel_1"');
    expect(page.indexOf('Posts may be missing')).toBeLessThan(page.indexOf('دیوار'));
  });

  it('comes before the way to what is new in a repeated analysis', () => {
    const since = { id: 'ana_0', createdAt: '2026-01-01T10:00:00.000Z', collection: 'Harbour' };
    const news = { choices: [since], since, notCompared: null, readAgain: [], counts: [], marks: {}, only: [], columns: [], comments: false };
    const loaded = vi.spyOn(newsOfPage, 'useNews').mockReturnValue({ news, answers: [], runs: null, price: undefined, writing: false, error: null, onSince() {}, onWrite() {} });
    const page = renderToStaticMarkup(<AnalysisBody analysis={analysis()} findings={[finding()]} check={<p>the check’s warning</p>} />);
    loaded.mockRestore();
    const [warning, way, quote] = ['the check’s warning', 'Go to “What is new”', 'دیوار'].map((words) => page.indexOf(words));
    expect(warning).toBeGreaterThan(-1);
    expect(way).toBeGreaterThan(warning!);
    expect(quote).toBeGreaterThan(way!);
  });
});

describe('a finding taken back after the answer was written', () => {
  const answer = { sections: [], groups: [], names: [], model: 'test/reconciler', writtenAt: '2026-01-02T10:05:00.000Z', costUsd: 0.01 };

  it('is said to be missing from the answer, with the way to write it again', () => {
    const page = html(analysis({ answer, takenBackSince: 1 }), [finding()]);
    expect(page).toContain('1 finding was taken back since this answer was written; the answer was written without it.');
    expect(page).toContain('Write the answer again');
    expect(html(analysis({ answer }), [finding()])).not.toContain('Write the answer again');
  });
});
