// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewsSection, Written } from '../src/client/findingNews/NewsSection.js';
import { useNews, type News } from '../src/client/findingNews/useNews.js';
import { mounted } from './helpers/mounted.js';
import type { NewsResponse } from '../src/client/findingNews/api.js';
import type { AnalysisView } from '../src/shared/questions.js';
import { NewsLine } from '../src/client/findingNews/NewsLine.js';
import { Findings } from '../src/client/questions/Findings.js';
import { readDaysWords, countedWords, markWords, newsHeadline, notAskedAlike, notWritten, type NewsGroup, type NewsView } from '../src/shared/findingNews.js';
import { addressWith, addressWithNews } from '../src/client/questions/useFindingView.js';
import { NO_FILTER, NO_SORT } from '../src/shared/findingFilter.js';
import { changeAnswerBlocks } from '../src/server/export/findingNews.js';
import { toHtml } from '../src/server/export/doc.js';
import type { FindingView } from '../src/shared/questions.js';

/** What the page of a repeated analysis says of what is new (#164). */

const since = { id: 'old', createdAt: '2026-03-01T10:00:00.000Z', collection: 'Harbour' };
const finding = (number: number, quote: string): FindingView => ({
  id: number, number, part: 1, excluded: false, excludedReason: null, channelId: 'c', channel: 'Channel', date: 1_700_000_000, url: null, postId: 1, quote, readerQuote: null,
  quoteStart: null, quoteEnd: null, translation: quote, verified: true, reason: null, values: [], dayMarks: undefined, origins: undefined,
});
const view = (more: Partial<NewsView> = {}): NewsView => ({
  choices: [since], since, notCompared: null, readAgain: [], comments: false, columns: [], marks: {},
  counts: [
    { group: 'known', now: 3, before: 3, excludedNow: 1, excludedBefore: 1 },
    { group: 'differently', now: 1, before: 1, excludedNow: 0, excludedBefore: 0 },
  ],
  only: [
    { finding: finding(2, 'the gate is shut'), group: 'gone_not_returned' },
    { finding: finding(3, 'read otherwise'), group: 'differently' },
  ],
  ...more,
});
const page = (news: Partial<News>) =>
  renderToStaticMarkup(<NewsSection analysisId="a" language="English" news={{ news: view(), answers: [], runs: null, price: { costUsd: 0.01, costHighUsd: 0.03, used: { new: 0, gone: 1 } }, writing: false, error: null, onSince() {}, onWrite() {}, ...news }} />);

describe('what is new, on the page', () => {
  const counts = [{ group: 'new_post' as const, now: 2, before: 0, excludedNow: 0, excludedBefore: 0 }];
  const line = (news: NewsView | null) => renderToStaticMarkup(<NewsLine view={news} sectionId="what-is-new" />);

  it('says near the top what is new, with a way to the section, or why nothing is compared', () => {
    expect(line(view({ counts }))).toContain('Since the earlier analysis: 2 new findings.');
    expect(line(view({ counts }))).toMatch(/<button[^>]*>Go to “What is new”<\/button>/);
    expect(line(view())).toContain('Nothing is new or gone in what could be compared.');
    expect(line(view({ notCompared: 'Nothing is compared: the two didn’t ask the same.', counts: [] }))).toContain('didn’t ask the same');
    expect(line(null)).toBe('');
    expect(page({})).toContain('id="what-is-new"');
  });

  it('has what a finding is since the earlier one right after its quote', () => {
    const columns = ['Actor', 'Place'].map((name) => ({ name, description: '', type: 'text' as const, values: [] }));
    const html = renderToStaticMarkup(<Findings columns={columns} findings={[finding(1, 'the gate')]} marks={{ 1: { words: 'known' } }} />);
    const heads = [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
    expect(heads).toEqual(['Quote', 'Since the earlier one', 'Actor', 'Place', 'Post']);
    expect(html.indexOf('>known<')).toBeLessThan(html.lastIndexOf('>Actor</bdi>'));
  });

  it('shows the lines of numbers, with what they count', () => {
    const numbers = (['before', 'now'] as const).map((origin) => ({ origin, postsRead: 40, channels: 3, postsWithFindings: 8, channelsWithFindings: 2, findings: 9, share: '20 %' }));
    const html = page({ news: view({ numbers }) });
    expect(html).toContain('Before: 40 posts read, 3 channels, 8 posts with a finding (20 %).');
    expect(html).toContain('verified findings that aren’t excluded');
    expect(html).toContain('the model’s reading alone');
  });

  it('names the days of reading above the written answer, each once', () => {
    const at = (readOn: string) => ({ ...since, readOn });
    const words = (a: string, b: string) => readDaysWords({ since: at(a), now: at(b) });
    expect(words('2026-03-01', '2026-03-08')).toBe('Reading their posts from Telegram ended on 2026-03-01 and 2026-03-08.');
    expect(words('2026-03-08', '2026-03-08')).toBe('Reading their posts from Telegram ended on 2026-03-08 for both, each in a reading of its own.');
  });

  it('offers to write it again once there is an answer about the chosen earlier one', () => {
    const answer = { since, now: { ...since, id: 'a' }, writtenAt: since.createdAt, findingsAt: since.createdAt, model: 'm', costUsd: 0, counts: [], sinceDeleted: false, excludedSince: 0, sections: [] };
    expect(page({ answers: [answer] })).toContain('Write it again');
    expect(page({ answers: [{ ...answer, since: { ...since, id: 'other' } }] })).toContain('Write what changed');
  });

  it('shows the numbers, the gone ones apart with why, and the price of writing it', () => {
    const html = page({});
    expect(html).toContain('the model read this post differently');
    expect(html).toContain('it is neither new nor gone');
    expect(html).toContain('No longer there (1)');
    expect(html).toContain('gone, because its post is no longer returned by Telegram');
    expect(html).toContain('not counted as gone (1)');
    expect(html).toContain('href="#/analysis/old/2"');
    expect(html).toContain('Write what changed');
    expect(html).toContain('$0.01');
    expect(html).not.toContain('deleted');
  });

  it('says on the Claude subscription the tokens of writing it, and no price of nothing', () => {
    const html = page({ price: { costUsd: 0, costHighUsd: 0, tokens: 18_000, tokensHigh: 42_000, used: { new: 0, gone: 1 } } });
    expect(html).toContain('It takes about 18,000 to 42,000 tokens on your Claude subscription.');
    expect(html).not.toContain('$0');
  });

  it('says in one sentence what is new, and apart what only the filter or the window did', () => {
    const counts = (group: NewsGroup, now: number, before = 0) => ({ group, now, before, excludedNow: 0, excludedBefore: 0 });
    expect(newsHeadline([counts('known', 3, 3)])).toBe('Nothing is new or gone.');
    expect(newsHeadline([counts('known', 3, 3), counts('differently', 1, 2)])).toBe('Nothing is new or gone in what could be compared.');
    const mixed = [counts('new_post', 2), counts('new_edited', 1), counts('new_kept', 4), counts('gone_edited', 0, 1), counts('gone_window', 0, 9)];
    expect(newsHeadline(mixed)).toBe('3 new findings, 4 findings of posts kept only now, 1 finding gone, 9 findings of posts outside the new window.');
    const html = page({ news: view({ counts: mixed }), price: { costUsd: 0.01, costHighUsd: 0.03, used: { new: 6, gone: 10 } } });
    expect(html).toContain('nobody said anything new');
    expect(html).toContain('6 of the 7 new and 10 of the 10 gone findings');
    expect(page({ news: view({ counts: mixed }), price: { costUsd: 0.01, costHighUsd: 0.03, used: { new: 7, gone: 10 } } })).not.toContain('The table counts all');
  });

  it('says of a failure what failed, once', () => {
    expect(notWritten('The key is refused.')).toBe('What changed couldn’t be written: The key is refused.');
    expect(notWritten(null)).toBe('What changed couldn’t be written.');
    expect(notWritten(notWritten('No.'))).toBe('What changed couldn’t be written: No.');
  });

  it('counts comments apart from posts', () => {
    const none = { findings: 0, posts: 0, channels: 0 };
    expect(countedWords({ before: { findings: 1, posts: 1, channels: 1 }, now: { ...none, comments: { comments: 3, underPosts: 2 } } })).toBe('before: 1 finding, 1 post, 1 channel · now: 3 comments under 2 posts');
    expect(countedWords({ before: none, now: { findings: 1, posts: 1, channels: 1 } })).toBe('before: none · now: 1 finding, 1 post, 1 channel');
    expect(countedWords({ before: { findings: 1, posts: 1, channels: 1 }, now: none })).toBe('before: 1 finding, 1 post, 1 channel · now: none');
  });

  it('keeps the filter of what is new in the address, beside the other filters and those of a second table', () => {
    const address = addressWithNews('#/analyses/x/y?a.q=quay&b.news=known', 'new_post', 'a.');
    expect(address).toBe('#/analyses/x/y?a.q=quay&b.news=known&a.news=new_post');
    expect(addressWith(address, NO_FILTER, NO_SORT, 'a.')).toBe('#/analyses/x/y?b.news=known&a.news=new_post');
    expect(addressWithNews(address, '', 'a.')).toBe('#/analyses/x/y?a.q=quay&b.news=known');
  });

  it('says that a known finding’s post was edited, with the way to both versions', () => {
    const edited = { group: 'known_edited' as const, now: 2, before: 3, excludedNow: 0, excludedBefore: 0 };
    const html = page({ news: view({ counts: [edited], only: [{ finding: finding(4, 'the quay closes'), group: 'known_edited' }] }) });
    expect(html).toContain('known; its post was edited since');
    expect(html).toContain('such as an added “not”');
    expect(html).toContain('Both versions');
    expect(page({})).not.toContain('Both versions');
    expect(newsHeadline([edited])).toBe('Nothing is new or gone.');
    expect(markWords({ group: 'known_edited', same: 1, comment: true })).toBe('known; the comment was edited since');
  });

  it('gives what a model wrote the direction of its language, also where it begins with a foreign word', () => {
    const none = { findings: 0, posts: 0, channels: 0 };
    const answer = {
      since, now: { ...since, id: 'a' }, writtenAt: '2026-04-01T10:00:00.000Z', findingsAt: '2026-04-01T09:59:00.000Z', model: 'm', costUsd: 0, counts: [], sinceDeleted: false, excludedSince: 0,
      sections: [{ title: 'Quay بسته شد', statements: [{ text: 'Harbour News می‌گوید اسکله بسته است.', now: [], before: [], takenOut: 0, counts: { now: none, before: none } }] }],
    };
    const html = renderToStaticMarkup(<Written analysisId="a" language="Persian" answer={answer} />);
    expect(html).toMatch(/<h3 dir="rtl"[^>]*>Quay/);
    expect(html).toContain('<p dir="rtl">Harbour News');
    const exported = toHtml(changeAnswerBlocks([answer], 'Persian'));
    expect(exported).toContain('<h3 dir="rtl">Quay');
    expect(exported).toContain('<p dir="rtl">Harbour News');
  });

  it('compares nothing where the question differs, and offers nothing to write', () => {
    const html = page({ news: view({ notCompared: notAskedAlike(['the question']), counts: [], only: [] }), price: undefined });
    expect(html).toContain('What differs: the question');
    expect(html).not.toContain('Write what changed');
  });

  it('keeps a written answer when the earlier analysis is deleted, and says so', () => {
    const html = page({
      news: null,
      answers: [{
        since, now: { ...since, id: 'a' }, writtenAt: '2026-04-01T10:00:00.000Z', findingsAt: '2026-04-01T09:59:00.000Z', model: 'm', costUsd: 0, counts: [], sinceDeleted: true, excludedSince: 2,
        sections: [{ title: '', statements: [{ text: 'A <b>claim</b>.', now: [1], before: [2], takenOut: 0, counts: { now: { findings: 1, posts: 1, channels: 1 }, before: { findings: 1, posts: 1, channels: 1 } } }, { text: 'B.', now: [], before: [], takenOut: 1, counts: { now: { findings: 0, posts: 0, channels: 0 }, before: { findings: 0, posts: 0, channels: 0 } } }] }],
      }],
    });
    expect(html).toContain('was deleted since');
    expect(html).toContain('2 findings were excluded after this was written');
    expect(html).toContain('before: 1 finding, 1 post, 1 channel · now: 1 finding, 1 post, 1 channel');
    expect(html).toContain('It names no finding.');
    expect(html).toContain('A &lt;b&gt;claim&lt;/b&gt;.');
    expect(html).not.toContain('href="#/analysis/old/2"');
  });
});

describe('asking what is new, on a page that stays', () => {
  const beforeAnyAnswer = 'Whether there is anything new couldn’t be loaded.';
  const about = (status: 'running' | 'done' | null, over: Partial<NewsView> = {}): NewsResponse => ({
    news: view(over),
    answers: [],
    runs: status ? { id: 'run_w', status, error: null, costUsd: 0 } : null,
  });
  const nothing: NewsResponse = { news: null, answers: [], runs: null };
  const analysis = (id: string, findings = 1) => ({ id, status: 'finished', findings, excluded: 0 }) as unknown as AnalysisView;

  function Page({ a }: { a: AnalysisView }) {
    const news = useNews(a);
    return news ? <NewsSection analysisId={a.id} language="English" news={news} /> : null;
  }

  /** A server whose answers about what is new wait until the test gives them; the others come at once. */
  function server() {
    const asked: { address: string; answer: (body: NewsResponse, status?: number) => void }[] = [];
    vi.stubGlobal('fetch', (address: string) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (/\/news\/answer/.test(address)) return Promise.resolve(json({ costUsd: 0.01, costHighUsd: 0.03, used: { new: 0, gone: 1 } }));
      if (address.startsWith('/api/runs/')) return Promise.resolve(json({ run: { status: 'running' } }));
      return new Promise<Response>((done) => asked.push({ address, answer: (body, status) => done(json(status ? { error: 'The server is starting.' } : body, status)) }));
    });
    return asked;
  }
  const writing = (page: Awaited<ReturnType<typeof mounted>>) => [...page.box.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Writing');

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the older of two late answers while the newer is on its way, never after it, and "Writing" ends', async () => {
    const asked = server();
    const page = await mounted(<Page a={analysis('a', 1)} />);
    await page.show(<Page a={analysis('a', 2)} />);
    await page.act(() => asked[0]!.answer(about('running')));
    expect(writing(page)).toBe(true);
    await page.act(() => asked[1]!.answer(about('done')));
    expect(writing(page)).toBe(false);
    await page.show(<Page a={analysis('a', 3)} />);
    await page.show(<Page a={analysis('a', 4)} />);
    await page.act(() => asked[3]!.answer(about('done')));
    await page.act(() => asked[2]!.answer(about('running')));
    expect(writing(page)).toBe(false);
    await page.leave();
  });

  it('drops an answer about the analysis that the page showed before', async () => {
    const asked = server();
    const page = await mounted(<Page a={analysis('a')} />);
    await page.show(<Page a={analysis('b')} />);
    await page.act(() => asked[1]!.answer(about(null)));
    await page.act(() => asked[0]!.answer(about(null, { notCompared: 'The old analysis says this.' })));
    expect(page.text()).toContain('Compared with');
    expect(page.text()).not.toContain('The old analysis says this.');
    await page.leave();
  });

  it('says that it couldn’t be loaded, asks again and clears the error, also where there was never anything new', async () => {
    const asked = server();
    const page = await mounted(<Page a={analysis('a', 1)} />);
    await page.act(() => asked[0]!.answer(nothing));
    expect(page.text()).toBe('');
    await page.show(<Page a={analysis('a', 2)} />);
    await page.act(() => asked[1]!.answer(nothing, 500));
    expect(page.text()).toContain(beforeAnyAnswer);
    expect(page.text()).toContain('The server is starting.');
    await page.act(() => vi.advanceTimersByTimeAsync(2000));
    await page.act(() => asked[2]!.answer(about(null)));
    expect(page.text()).toContain('Compared with');
    expect(page.text()).not.toContain('The server is starting.');
    await page.leave();
  });

  it('says so after a 404 too, and asks no more', async () => {
    const asked = server();
    const page = await mounted(<Page a={analysis('a')} />);
    await page.act(() => asked[0]!.answer(nothing, 404));
    expect(page.text()).toContain(beforeAnyAnswer);
    await page.act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked).toHaveLength(1);
    await page.leave();
  });
});
