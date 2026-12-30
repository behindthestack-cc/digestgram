// @vitest-environment happy-dom
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunPage } from '../src/client/pages/Run.js';
import { CollectionView } from '../src/client/pages/Collection.js';
import { AfterSelection } from '../src/client/runs/AfterSelection.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL } from './helpers/frozenDb.js';
import { mounted } from './helpers/mounted.js';
import { stubEventSource } from './helpers/fakeEventSource.js';
import { AnalysisPage } from '../src/client/pages/Analysis.js';
import { CommentsPage } from '../src/client/pages/Comments.js';
import { RefreshPage } from '../src/client/refresh/RefreshPage.js';
import { ScopeCheckPage } from '../src/client/scopeCheck/ScopeCheckPage.js';
import { PhaseStrip } from '../src/client/runs/PhaseStrip.js';
import { RunPosts } from '../src/client/runs/RunPosts.js';
import { RunLog } from '../src/client/runs/RunLog.js';
import { AfterRun } from '../src/client/runs/AfterRun.js';
import type { ChannelRecord, PostRecord, RunEvent, RunSummary } from '../src/shared/types.js';
import type { SelectionDetail } from '../src/shared/collections.js';

/** The page of a walk's run: which steps it got through, its posts and what it says afterwards (#93). */

/** A server of runs that answers what `answers` holds for an address, and an event stream that sends `events`. */
function server(answers: Record<string, () => unknown>, events: Record<string, RunEvent[]> = {}) {
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${address}`];
    if (!answer) throw new Error(`The fake server has no answer for ${address}`);
    const body = await answer();
    const refused = body instanceof Error;
    return new Response(JSON.stringify(refused ? { error: body.message } : body), { status: refused ? 400 : 200 });
  });
  stubEventSource((source) => queueMicrotask(() => source.open(events[source.runId] ?? [])));
}

const stats = () => ({
  funnel: { channelsDiscovered: 1, channelsFetched: 1, channelsExpanded: 0, channelsGatedOut: 0, postsFetched: 13, postsAfterPrefilter: 11, postsAfterJev: 0, postsInDigest: 0 },
  cost: { totalUsd: 0, jevCalls: 0, jevInputTokens: 0, jevCostUsd: 0, chatCalls: 0, chatInputTokens: 0, chatOutputTokens: 0 },
  models: {},
  depthReached: 0,
});

const run = (over: Partial<RunSummary> = {}): RunSummary =>
  ({ id: 'run_a', projectId: 'prj_1', projectName: 'Rock pools', kind: 'walk', status: 'running', phase: 'crawl', createdAt: '2026-03-01T10:00:00.000Z',
    error: null, selectionId: null, collectionId: 'col_1', digestId: null, stats: stats(), ...over }) as unknown as RunSummary;

const channel = (over: Partial<ChannelRecord> = {}): ChannelRecord => ({
  tgId: '-1001', username: 'invented_seed', title: 'Rock pool diary', about: null, participants: null, depth: 0, discoveredVia: null, status: 'fetched', score: null, reason: null,
  stats: { postsFetched: 13, postsAfterPrefilter: 11, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 }, ...over,
});

const answer = (r: RunSummary, channels: ChannelRecord[] = []) => () => ({ run: r, channels, edges: [] });
const logged = (message: string, id = 1): RunEvent => ({ id, ts: new Date(2026, 2, 1).toISOString(), type: 'log', level: 'info', message }) as unknown as RunEvent;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a digest that was stopped', () => {
  const counted = (more: object) => ({ ...stats(), ...more }) as unknown as RunSummary['stats'];
  const stopped = (kind: 'walk' | 'digest') =>
    run({ kind, status: 'failed', phase: 'failed', error: 'Reading stopped: no credit', analysisId: 'ana_1', selectionId: 'sel_1', stats: counted({ cost: { ...stats().cost, totalUsd: 0.5 } }) });

  it.each(['walk', 'digest'] as const)('says why on the page of its %s run and offers to continue at a price', async (kind) => {
    server({
      'GET /api/runs/run_a': answer(stopped(kind)),
      'GET /api/runs/run_a/continue': () => ({ costUsd: 0.12, costHighUsd: 0.34 }),
      'POST /api/runs/run_a/continue': () => ({ runId: 'run_b' }),
    });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain('Reading stopped: no credit');
    expect(page.text()).toContain('$0.12 to $0.34. Spent so far: $0.50.');
    await page.click('Continue');
    expect(window.location.hash).toBe('#/run/run_b');
    await page.leave();
  });

  it.each([
    [{ runId: 'run_b' }, '#/run/run_b'],
    [{ refreshId: 'ref_1' }, '#/refresh/ref_1'],
  ])('leads to what goes on with it instead of offering it: %o', async (there, address) => {
    server({ 'GET /api/runs/run_a': answer(stopped('digest')), 'GET /api/runs/run_a/continue': () => there });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.box.innerHTML).toContain(`href="${address}"`);
    expect(page.text()).not.toContain('Continue this digest');
    await page.leave();
  });

  const OFFERED = { costUsd: 0.12, costHighUsd: 0.34 };
  it.each([
    ['offers writing it anew as the lesser way, and says that every post is read again', OFFERED, 'Writing it anew from the selection reads every post again and costs the whole price.', false],
    ['does so too where it was continued already', { runId: 'run_b' }, 'Writing it anew from the selection reads every post again and costs the whole price.', false],
    ['leaves writing it again as the way on where it can’t be continued', {}, 'Write it again from the selection.', true],
    ['does so too, and says so, where that can’t be asked', new Error('The database is busy.'), 'Write it again from the selection.', true],
  ])('%s', async (_what, there, words, main) => {
    const selection = { id: 'sel_1', projectId: 'prj_1', status: 'finished', brokeOff: false, snapshot: null, collection: { status: 'finished' }, stages: { read: 13, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 9, kept: 4 } };
    server({ 'GET /api/runs/run_a': answer(stopped('walk')), 'GET /api/runs/run_a/continue': () => there, 'GET /api/selections/sel_1': () => ({ selection }) });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain(`The walk and the selection are finished and kept. ${words}`);
    const write = [...page.box.querySelectorAll('button')].find((b) => b.textContent === 'Write digest')!;
    expect(write.className.includes('bg-accent')).toBe(main);
    expect(page.text().includes('The database is busy.')).toBe(there instanceof Error);
    await page.leave();
  });

  const onClaude = { subscriptionTokens: 1500 };
  it('says what all attempts so far took, on both model sources', async () => {
    const before = { continues: { runId: 'run_0', costUsd: 0.25, subscriptionTokens: 500 }, cost: { ...stats().cost, totalUsd: 0.5, ...onClaude } };
    server({
      'GET /api/runs/run_a': answer({ ...stopped('digest'), stats: counted(before) }),
      'GET /api/runs/run_a/continue': () => ({ costUsd: 0.12, costHighUsd: 0.34 }),
    });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain('Spent so far: $0.75 · 2,000 tokens on your Claude subscription.');
    await page.leave();
  });

  it.each([
    ['both on OpenRouter', 0.5, {}, 0.2, {}, 'What it went on from cost $0.50', '$0.20For going on'],
    ['both on the Claude subscription', 0, onClaude, 0, onClaude, 'What it went on from cost 1,500 tokens on your Claude subscription', '1,500 tokens on your Claude subscriptionFor going on'],
    ['one of each', 0.5, {}, 0, onClaude, 'What it went on from cost $0.50', '1,500 tokens on your Claude subscriptionFor going on'],
  ] as const)('names what it went on from beside its own cost, %s', async (_name, beforeUsd, beforeTokens, ownUsd, ownTokens, before, own) => {
    const next = run({ kind: 'digest', status: 'done', phase: 'done', stats: counted({ continues: { runId: 'run_a', costUsd: beforeUsd, ...beforeTokens }, cost: { ...stats().cost, totalUsd: ownUsd, ...ownTokens } }) });
    server({ 'GET /api/runs/run_a': answer(next) });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain(before);
    expect(page.text()).toContain(own);
    await page.leave();
  });
});

/** As the server refuses a digest's cancel. */
const refusal = "The writer has started, so this digest can't be cancelled any more.";

describe('a refused cancel', () => {
  const beat = (page: Awaited<ReturnType<typeof mounted>>) => page.act(() => vi.advanceTimersByTimeAsync(2000));

  it.each(['walk', 'digest'] as const)('stays on the page of a %s run until the next click', async (kind) => {
    vi.useFakeTimers();
    let cancels = 0;
    server({
      'GET /api/runs/run_a': answer(run({ kind, phase: 'read' })),
      'POST /api/runs/run_a/cancel': () => (++cancels === 1 ? new Error(refusal) : new Promise(() => {})),
    });
    const page = await mounted(<RunPage id="run_a" />);
    await page.click('Cancel');
    await beat(page);
    expect(page.text()).toContain(refusal);

    await page.click('Cancel');
    expect(page.text()).not.toContain(refusal);
    await page.leave();
  });

  it('goes at the end of the run', async () => {
    vi.useFakeTimers();
    let ended = false;
    server({
      'GET /api/runs/run_a': () => answer(run(ended ? { status: 'done', phase: 'done' } : {}))(),
      'POST /api/runs/run_a/cancel': () => new Error(refusal),
    });
    const page = await mounted(<RunPage id="run_a" />);
    await page.click('Cancel');
    expect(page.text()).toContain(refusal);

    ended = true;
    await beat(page);
    expect(page.text()).not.toContain(refusal);
    await page.leave();
  });

  it('of the question a run started goes at the end of the question', async () => {
    vi.useFakeTimers();
    let ended = false;
    server({
      'GET /api/runs/run_q': () => answer(run({ id: 'run_q', kind: 'question', ...(ended ? { status: 'done', phase: 'done' } : {}) }))(),
      'POST /api/runs/run_q/cancel': () => new Error(refusal),
    });
    const walk = run({ status: 'done', phase: 'done', stats: { ...stats(), thenRun: { choice: 'prompt', runId: 'run_q', analysisId: 'ana_1', name: 'Crabs' } } as never });
    const selection = { id: 'sel_1', projectId: 'prj_1', status: 'finished', collection: { status: 'finished' } } as never;
    const page = await mounted(<AfterSelection run={walk} selection={selection} />);
    await page.click('Cancel');
    expect(page.text()).toContain(refusal);

    ended = true;
    await beat(page);
    expect(page.text()).not.toContain(refusal);
    await page.leave();
  });
});

describe('a walk whose digest is being written', () => {
  it('says, where Cancel was, that it is too late', async () => {
    server({ 'GET /api/runs/run_a': answer(run({ phase: 'write' })) });
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain('It is too late to cancel.');
    expect([...page.box.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Cancel');
    await page.leave();
  });
});

describe('going from one run straight to another', () => {
  it('shows only the second, after a spinner and nothing of the first', async () => {
    let second!: (v: unknown) => void;
    server(
      {
        'GET /api/runs/run_a': answer(run({ id: 'run_a' }), [channel({ title: 'Channel of A' })]),
        'GET /api/runs/run_b': () => new Promise((done) => (second = done)),
      },
      { run_a: [logged('A wrote this')] },
    );
    const page = await mounted(<RunPage id="run_a" />);
    await page.act(() => [...page.box.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Log'))!.click());
    expect(page.text()).toContain('A wrote this');

    await page.show(<RunPage id="run_b" />);
    expect(page.text()).toBe('');
    expect(page.box.querySelector('.animate-spin')).not.toBeNull();

    await page.act(() => second({ run: run({ id: 'run_b', status: 'done', phase: 'done' }), channels: [channel({ title: 'Channel of B', score: 0.5 })], edges: [] }));
    expect(page.text()).toContain('Channel of B');
    expect(page.text()).toContain('Log (0)');
    expect(page.text()).not.toContain('A wrote this');
    await page.leave();
  });
});

const reached = (phase: string): RunEvent => ({ type: 'phase', data: { phase } }) as unknown as RunEvent;
const strip = (status: 'done' | 'failed' | 'running', phases: string[]) =>
  renderToStaticMarkup(<PhaseStrip status={status} phase={status === 'running' ? (phases.at(-1) as never) : (status as never)} events={phases.map(reached)} />);
const states = (html: string) => [...html.matchAll(/data-state="(\w+)"/g)].map((m) => m[1]);

describe('the steps of a run', () => {
  it('shows all of a finished run as done', () => {
    expect(states(strip('done', ['resolve_seeds', 'crawl']))).toEqual(Array(7).fill('done'));
  });

  it('shows where a failed run stopped, and nothing after it as done', () => {
    expect(states(strip('failed', ['resolve_seeds', 'crawl']))).toEqual(['done', 'stopped', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(strip('failed', ['resolve_seeds', 'crawl'])).toContain('(stopped here)');
    expect(states(strip('failed', []))).toEqual(Array(7).fill('todo'));
  });

  it('shows the step a running run is in', () => {
    expect(states(strip('running', ['resolve_seeds', 'crawl', 'jev']))).toEqual(['done', 'done', 'active', 'todo', 'todo', 'todo', 'todo']);
  });
});

const post = (n: number): PostRecord =>
  ({ id: n, channelTgId: '-1001', channelTitle: 'Rock pool diary', msgId: n, date: 1_772_000_000, text: `Crab ${n}`, views: 0, forwards: 0, isForward: false,
    hasMedia: false, links: [], comments: 'unknown', reactions: 'unknown', url: `https://t.me/invented/${n}`, prefilter: 'keep', prefilterReason: null, jev: null, llm: null }) as unknown as PostRecord;

describe('the posts of a run', () => {
  const render = (n: number) =>
    renderToStaticMarkup(<RunPosts posts={Array.from({ length: n }, (_, i) => post(i))} stage="all" onStage={() => {}} selectionId="sel_1" />);

  it('lead to all of them when only the first 200 are shown', () => {
    expect(render(201)).toContain('The first 200 of 201 posts');
    expect(render(201)).toContain('href="#/selection/sel_1"');
    expect(render(200)).not.toContain('first 200');
  });

  it('say once, above the list, that an old collection has no comments and reactions', () => {
    const html = render(3);
    expect(html).toContain('read before comments and reactions were stored');
    expect(html).not.toContain('comments and reactions unknown');
  });
});

describe('the time of an event', () => {
  it('is written the same way whatever the machine’s locale', () => {
    const event = { id: 1, ts: new Date(2026, 11, 7, 15, 4, 5).toISOString(), type: 'log', level: 'info', message: 'Reading' } as unknown as RunEvent;
    expect(renderToStaticMarkup(<RunLog events={[event]} />)).toContain('3:04:05 PM');
  });
});

describe('after a run', () => {
  const selection = { id: 'sel_1', projectId: 'prj_1', status: 'finished', brokeOff: false, snapshot: null, collection: { status: 'incomplete' },
    stages: { read: 100, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 99, kept: 1 } } as unknown as SelectionDetail;

  it('says the warnings of the selection it made', () => {
    const html = renderToStaticMarkup(<AfterRun selection={selection} />);
    expect(html).toContain('Almost nothing is kept');
    expect(html).toContain('The collection is incomplete');
    expect(html).toContain('href="#/selection/sel_1/new/looser"');
    expect(html).toContain('href="#/project/prj_1"');
  });
});

const lines = (box: HTMLElement) => [...box.querySelectorAll('p')].map((p) => p.textContent);
const nothingLeft = { postsFetched: 13, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 };

describe('the posts Jev kept of a channel', () => {
  it.each([
    ['it was judged and kept nothing', 'cancelled', { score: 0 }, '13 read → 11 prefilter → 0 jev'],
    ['the walk ended before judging it', 'cancelled', {}, '13 read → 11 prefilter → not counted'],
    ['the walk still goes on', 'running', {}, '13 read → 11 prefilter → not counted yet'],
    ['the prefilter left nothing to ask about', 'cancelled', { stats: nothingLeft }, '13 read → 0 prefilter → 0 jev'],
    ['the run is done', 'done', {}, '13 read → 11 prefilter → 0 jev'],
    ['it is queued', 'running', { status: 'queued' as const }, 'not read'],
    ['it could not be read', 'cancelled', { status: 'failed' as const }, 'not read'],
  ] as const)('says, where %s (run %s)', async (_case, status, over, line) => {
    server({ 'GET /api/runs/run_a': answer(run({ status }), [channel(over)]) });
    const page = await mounted(<RunPage id="run_a" />);
    expect(lines(page.box)).toContain(line);
    await page.leave();
  });
});

describe('a walk that an older release cancelled', () => {
  it.each([
    ['0.4.0', FROZEN_040_SQL, 'run_mtr0fc00jj6a96y4', 'col_mtr0fc00jg4g278k', 11],
    ['0.5.0', FROZEN_050_SQL, 'run_mxa6m5c0ouma4svy', 'col_mxa6m5c03qcrc293', 8],
  ])('says that Jev’s posts weren’t counted, with the data of %s', async (_release, sql, runId, collectionId, afterPrefilter) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-old-walk-'));
    const frozen = buildFrozenDb(dir, sql);
    fs.writeFileSync(path.join(dir, 'config.yaml'), `storage:\n  dbPath: ${frozen.file}\n`);
    vi.stubEnv('CONFIG_PATH', path.join(dir, 'config.yaml'));
    // The app holds one database, so each release gets it anew.
    vi.resetModules();
    const { appOf } = await import('./helpers/appOf.js');
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerCollections } = await import('../src/server/api/collections.js');
    const { getDb } = await import('../src/server/sqlite.js');
    const app = appOf(registerRuns, registerCollections);
    try {
      server({});
      vi.stubGlobal('fetch', async (url: string) => {
        const res = await app.inject(url);
        return new Response(res.body, { status: res.statusCode });
      });

      const page = await mounted(<RunPage id={runId} />);
      await vi.waitFor(() => expect(lines(page.box)).toContain(`13 read → ${afterPrefilter} prefilter → not counted`));
      await page.leave();

      const { collection } = (await app.inject(`/api/collections/${collectionId}`)).json();
      expect(renderToStaticMarkup(<CollectionView collection={collection} />)).toContain('13 read; how many passed the walk&#x27;s thresholds wasn&#x27;t counted');
    } finally {
      await app.close();
      getDb().close();
      frozen.close();
      fs.rmSync(dir, { recursive: true, force: true });
      vi.unstubAllEnvs();
    }
  });
});

describe('a page whose first request fails', () => {
  const TRYING = 'Trying again every few seconds.';
  /** Answers every request with a failure of this status, and counts them. */
  const failing = (status: number) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (address: string) => (asked.push(address), new Response('{"error":"Not now."}', { status })));
    stubEventSource();
    return asked;
  };
  const pages = {
    run: <RunPage id="run_a" />,
    analysis: <AnalysisPage id="ana_1" />,
    comments: <CommentsPage id="set_1" />,
    refresh: <RefreshPage id="ref_1" />,
    'scope check': <ScopeCheckPage id="chk_1" />,
  };

  it.each(Object.entries(pages))('of the %s shows the error and that it goes on, and after a 404 the error alone', async (_, pageOf) => {
    vi.useFakeTimers();
    failing(500);
    const broken = await mounted(pageOf);
    expect(broken.text()).toContain('Not now.');
    expect(broken.text()).toContain(TRYING);
    await broken.leave();

    const asked = failing(404);
    const gone = await mounted(pageOf);
    expect(gone.text()).toBe('Not now. It may have been deleted.');
    const before = asked.length;
    await gone.act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked).toHaveLength(before);
    await gone.leave();
  });

  it('shows the run and its log once the server answers, although the log’s connection was closed', async () => {
    vi.useFakeTimers();
    let up = false;
    let asked = 0;
    vi.stubGlobal('fetch', async () => (asked++, new Response(up ? JSON.stringify({ run: run({ status: 'done', phase: 'done' }), channels: [], edges: [] }) : '{"error":"Starting."}', { status: up ? 200 : 502 })));
    stubEventSource((source) => queueMicrotask(() => (up ? source.open([logged('Read the channels')]) : source.refuse())));
    const page = await mounted(<RunPage id="run_a" />);
    expect(page.text()).toContain(TRYING);

    up = true;
    await page.act(() => vi.advanceTimersByTimeAsync(2000));
    await page.click('Log (1)');
    expect(page.text()).toContain('Read the channels');
    // It has ended, and its log is there: one more answer finds the connection open, and nothing is asked after it.
    await page.act(() => vi.advanceTimersByTimeAsync(2000));
    const before = asked;
    await page.act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked).toBe(before);
    await page.leave();
  });
});

describe('the log on the page of a question that runs', () => {
  it('goes on after its connection was closed', async () => {
    vi.useFakeTimers();
    const view = { id: 'ana_1', selectionId: 'sel_1', runId: 'run_1', status: 'running', createdAt: '2026-03-01T10:00:00.000Z', question: 'Which pools?', posts: 40, postsRead: 8, findings: 0,
      unverified: 0, corrected: 0, postsWithFindings: 0, excluded: 0, excludedSince: 0, madeFrom: null, columns: [], parts: [], answer: null, costUsd: 0, reading: null, language: 'English', reader: 'test/reader' };
    const bodies: Record<string, unknown> = { '/api/analyses/ana_1': { analysis: view }, '/api/analyses/ana_1/findings': { findings: [] }, '/api/runs/run_1': { run: run({ id: 'run_1', kind: 'question' }) } };
    vi.stubGlobal('fetch', async (address: string) => new Response(JSON.stringify(bodies[address] ?? { error: 'Not here.' }), { status: address in bodies ? 200 : 404 }));
    let refuse = true;
    stubEventSource((source) => queueMicrotask(() => (refuse ? source.refuse() : source.open([logged('Read a part')]))));
    const page = await mounted(<AnalysisPage id="ana_1" />);
    expect(page.text()).not.toContain('Read a part');

    refuse = false;
    await page.act(() => vi.advanceTimersByTimeAsync(2000));
    expect(page.text()).toContain('Read a part');
    await page.leave();
  });
});
