import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openUpToDate } from '../src/server/db/open.js';
import { withSoleUse } from '../src/server/db/transactions.js';
import { buildFrozenDb, readTree } from './helpers/frozenDb.js';
import { freePort, nodeArgs, stopProcess } from './helpers/serverProcess.js';
import { storedStates } from './helpers/storedRows.js';

/**
 * A run that was running when the server stopped is shown as failed at the next start (#77). And a
 * stop ends, and leaves all in the one database file (#264).
 */

const root = process.cwd();
const MESSAGE = 'The server stopped during this run.';
const LEFT_ALONE = 'Another program has the database open';

const children: ChildProcess[] = [];
const folders: string[] = [];
const models: http.Server[] = [];

afterAll(async () => {
  await Promise.all(children.map((child) => stopProcess(child)));
  models.forEach((model) => model.close());
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-interrupted-'));
  folders.push(dir);
  return dir;
}

type StopIn = 'walk' | 'writer' | 'jev' | 'nowhere';

/**
 * The real server as a process on the database in `dir`. Nothing of the developer's setup is read.
 * With `stopIn`, Telegram and the models are fakes.
 */
async function launch(dir: string, stopIn?: StopIn, config: object = {}, env: NodeJS.ProcessEnv = {}) {
  const port = await freePort();
  const configPath = path.join(dir, `config-${port}.yaml`);
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      server: { port, publicDir: path.join(dir, 'no-client') },
      storage: { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') },
      ...config,
    }),
  );
  const child = spawn(process.execPath, nodeArgs('src/server/main.ts', stopIn ? ['preloadFakeRun.ts'] : []), {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, CONFIG_PATH: configPath, STOP_IN: stopIn, ...(stopIn ? { OPENROUTER_API_KEY: 'sk-or-invented' } : {}), ...env },
  });
  children.push(child);
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (err += chunk));
  /** How the process ended: by itself with a code, or by a signal. */
  const exit = new Promise<{ code: number | null; signal: string | null }>((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  return { child, port, exit, out: () => out, err: () => err };
}

/** `launch`, once the server listens. */
async function serve(dir: string, stopIn?: StopIn, config: object = {}, env: NodeJS.ProcessEnv = {}) {
  const { child, port, exit, out, err } = await launch(dir, stopIn, config, env);
  const printed = async (text: string) => {
    while (!out().includes(text)) {
      if (child.exitCode !== null) throw new Error(`The server ended.\n${out()}${err()}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  await printed('config   :');
  const api = async (route: string, body?: object): Promise<any> => {
    const res = await fetch(`http://127.0.0.1:${port}/api${route}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const answer = await res.json();
    if (!res.ok) throw new Error(`${route}: ${JSON.stringify(answer)}`);
    return answer;
  };
  /** The stored events of a run: the stream sends them at once and then stays open. */
  const events = async (runId: string): Promise<any[]> => {
    const abort = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${runId}/events`, { signal: abort.signal });
    const reader = res.body!.getReader();
    let sent = '';
    let quiet: NodeJS.Timeout | undefined;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        sent += new TextDecoder().decode(value, { stream: true });
        clearTimeout(quiet);
        quiet = setTimeout(() => abort.abort(), 300);
      }
    } catch (error) {
      if (!abort.signal.aborted) throw error;
    }
    return sent.split('\n\n').filter((block) => block.startsWith('data: ')).map((block) => JSON.parse(block.slice(6)));
  };
  /** Follows a run's events and stays connected, as an open page does. `over` settles when the server ends the connection. */
  const follow = async (runId: string) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${runId}/events`);
    const reader = res.body!.getReader();
    await reader.read();
    const over = (async () => {
      try {
        while (!(await reader.read()).done);
      } catch {
        // cut off, which ends it too
      }
    })();
    return { over };
  };
  /** Sends the signal and says how the process ended, and after how long. One that doesn't end fails here. */
  const stop = async (signal: NodeJS.Signals = 'SIGTERM') => {
    const sent = performance.now();
    child.kill(signal);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      // Generous: it shows that the stop ends, not how long a busy machine takes for it.
      timer = setTimeout(() => reject(new Error(`The server didn't end after ${signal}.\n${out()}${err()}`)), 15_000);
    });
    try {
      return { ...(await Promise.race([exit, late])), ms: performance.now() - sent };
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    api, events, printed, follow, stop, out, err,
    exited: () => exit,
    signal: (signal: NodeJS.Signals) => child.kill(signal),
    kill: () => stopProcess(child),
    end: () => stopProcess(child, 'SIGTERM'),
  };
}
type Server = Awaited<ReturnType<typeof serve>>;

async function startRun(server: Server, seeds = ['invented_quay'], thenRun = 'digest'): Promise<string> {
  const { project } = await server.api('/projects', {
    name: 'Harbour walls',
    brief: { description: 'Who lives on harbour walls', answers: [], keywords: [], topicStatement: 'Life on harbour walls', exclusions: [] },
    seeds: seeds.map((username, i) => ({ tgId: String(i + 1), username, title: username, participants: 1000 })),
    settings: { depth: 1, lookbackHours: 24, postsPerChannel: 300, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  });
  // A project made over the API runs nothing on its selection unless asked (#114).
  return (await server.api(`/projects/${project.id}/runs`, { thenRun })).runId;
}

/** Starts a run and waits until it is where the fakes stop it. */
async function startStuckRun(server: Server): Promise<string> {
  const runId = await startRun(server);
  await server.printed('STOPPED_THERE');
  return runId;
}

/** Waits until a run has ended, and returns it. */
async function ended(server: Server, runId: string) {
  for (;;) {
    const { run } = await server.api(`/runs/${runId}`);
    if (run.status !== 'running') return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function partStates(dir: string, runId: string) {
  const d = new DatabaseSync(path.join(dir, 'db.sqlite'), { readOnly: true });
  try {
    return storedStates(d, runId);
  } finally {
    d.close();
  }
}

/**
 * The model's endpoint in this process, for the real llm.ts of a server. It holds its first answer
 * until `answer` is called, and says what it was asked. With `refuses` it accepts no key.
 */
async function fakeModelServer({ refuses = false } = {}) {
  const asked: ('jev' | 'chat')[] = [];
  let release = () => {};
  let held = () => {};
  const holding = new Promise<void>((resolve) => (held = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const json = (status: number, value: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (req.method === 'GET') return json(200, { data: [] });
    const { questions } = JSON.parse(body);
    asked.push(questions ? 'jev' : 'chat');
    if (asked.length === 1) {
      held();
      await released;
    }
    if (refuses) return json(401, { error: 'no such key' });
    // The writer is refused for good, so a run that goes on ends.
    if (!questions) return json(400, { error: 'refused' });
    const answers = Object.keys(questions).map((key) => [key, key.startsWith('rel_') ? { type: 'noul', noul: 0.9 } : key.startsWith('sig_') ? { type: 'score', score: 2.4, confidence: 0.9 } : { type: 'choice', choice: 'news', confidence: 0.9 }]);
    return json(200, { model: 'invented/jev', answers: Object.fromEntries(answers), usage: {} });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  models.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`, holds: () => holding, answer: () => release(), asked: () => asked };
}

describe('a run that was running when the server stopped', () => {
  it.each([
    ['walk', ['incomplete', 'incomplete']],
    // The walk was over and every post judged: stopping later takes nothing from them.
    ['writer', ['finished', 'finished']],
  ] as const)('is failed at the next start, stopped in the %s', { timeout: 60_000 }, async (place, states) => {
    const dir = folder();
    const first = await serve(dir, place);
    const runId = await startStuckRun(first);
    const before = await first.api(`/runs/${runId}`);
    const posts = await first.api(`/runs/${runId}/posts`);
    const events = (await first.events(runId)).length;
    expect(before.run.status).toBe('running');
    expect(posts.posts).toHaveLength(3);
    await first.kill();

    const second = await serve(dir);
    const { run } = await second.api(`/runs/${runId}`);
    expect(run).toEqual({ ...before.run, status: 'failed', phase: 'failed', error: MESSAGE });
    expect([run.stats.finishedAt, run.stats.durationMs]).toEqual([null, null]);
    expect(await second.api(`/runs/${runId}/posts`)).toEqual(posts);
    // As a failed run gets them from the ledger.
    expect((await second.events(runId)).slice(events)).toMatchObject([
      { type: 'error', level: 'error', message: MESSAGE },
      { type: 'error', level: 'error', message: MESSAGE, data: { digestId: null, stats: run.stats } },
    ]);
    expect(second.out()).not.toContain(LEFT_ALONE);
    // Read beside the server, which has given the database back.
    expect(partStates(dir, runId)).toEqual(states);
    await second.end();
  });

  it('is left alone while another server has the database open, and marked at a later start', { timeout: 90_000 }, async () => {
    const dir = folder();
    const first = await serve(dir, 'walk');
    const runId = await startStuckRun(first);

    const second = await serve(dir);
    expect(second.out().split('\n').filter((line) => line.includes(LEFT_ALONE))).toHaveLength(1);
    expect((await second.api(`/runs/${runId}`)).run.status).toBe('running');
    // The first is not disturbed: it can still write.
    await first.api('/settings', { reasoningEffort: 'low' });
    await second.end();
    expect((await first.api(`/runs/${runId}`)).run.status).toBe('running');
    await first.kill();

    const third = await serve(dir);
    expect((await third.api(`/runs/${runId}`)).run.status).toBe('failed');
    await third.end();
  });
});

describe('a selection that was being made when the server stopped (#88)', () => {
  it('keeps the answers it got, and the next one asks only for the rest', { timeout: 90_000 }, async () => {
    const dir = folder();
    // One post in a request and one request at a time: two answers are stored when the third is asked for.
    const config = { jev: { maxPostsPerRequest: 1 }, llm: { maxConcurrency: 1 } };
    const change = { criteria: { topicStatement: 'Tides' } };
    const first = await serve(dir, 'jev', config);
    // The fake writer fails, which takes nothing from the walk's selection.
    const walk = await ended(first, await startRun(first));
    const job = await first.api(`/selections/${walk.selectionId}/selections`, change);
    await first.printed('STOPPED_THERE');
    await first.kill();

    const second = await serve(dir, 'nowhere', config);
    expect((await second.api(`/runs/${job.runId}`)).run).toMatchObject({ status: 'failed', error: MESSAGE, stats: { cost: { jevCalls: 2 } } });
    expect((await second.api(`/selections/${job.selectionId}`)).selection).toMatchObject({ status: 'incomplete', stages: { kept: 2, withoutAnswer: 1 } });

    // From the one that stopped and from the one it was started from: both find the two answers.
    const again = await second.api(`/selections/${job.selectionId}/preview`, { askAgain: true });
    expect(again.preview.ask).toMatchObject({ posts: 1, reused: 2, costUsd: null });
    const next = await second.api(`/selections/${walk.selectionId}/selections`, change);
    expect(await ended(second, next.runId)).toMatchObject({ status: 'done', stats: { cost: { jevCalls: 1 }, estimate: { posts: 1, reused: 2 } } });
    expect((await second.api(`/selections/${next.selectionId}`)).selection).toMatchObject({ status: 'finished', stages: { kept: 3 } });
    await second.end();
  });
});

/** Changes not yet in the database file: what a copy of that file alone would miss. */
const leftInLog = (dir: string) => fs.statSync(path.join(dir, 'db.sqlite-wal'), { throwIfNoEntry: false })?.size ?? 0;

const CHANGE = { reasoningEffort: 'low' };

describe('stopping the server (#264)', () => {
  /** A server with an event connection open, a job under way and a change just made. */
  async function busy(disconnect: 'never' | 'slow' | 'fails', env: NodeJS.ProcessEnv = {}) {
    const dir = folder();
    const server = await serve(dir, 'walk', {}, { DISCONNECT: disconnect, ...env });
    const runId = await startStuckRun(server);
    const page = await server.follow(runId);
    await server.api('/settings', CHANGE);
    return { dir, server, runId, page };
  }

  it('ends although a page is open, a job under way and Telegram never answers, and at once at a later second signal', { timeout: 90_000 }, async () => {
    const waited = await busy('never');
    const first = await waited.server.stop();
    expect(first, waited.server.err()).toMatchObject({ code: 0, signal: null });
    expect(leftInLog(waited.dir)).toBe(0);

    // The database file alone, as a backup would take it, and the next start on it.
    const copy = folder();
    fs.copyFileSync(path.join(waited.dir, 'db.sqlite'), path.join(copy, 'db.sqlite'));
    const next = await serve(copy);
    expect(await next.api('/settings')).toMatchObject(CHANGE);
    expect((await next.api(`/runs/${waited.runId}`)).run).toMatchObject({ status: 'failed', error: MESSAGE });
    await next.end();

    const hurried = await busy('never');
    const sent = performance.now();
    hurried.server.signal('SIGTERM');
    // The page's connection is ended without waiting for Telegram, so long before the first stop ended.
    await hurried.page.over;
    expect(performance.now() - sent).toBeLessThan(first.ms / 2);
    await hurried.server.printed('DISCONNECTING');
    // Later than npm passes a Ctrl-C on: somebody doesn't want to wait.
    await new Promise((resolve) => setTimeout(resolve, 600));
    const second = await hurried.server.stop('SIGINT');
    expect(second, hurried.server.err()).toMatchObject({ code: 0, signal: null });
    expect(leftInLog(hurried.dir)).toBe(0);
    expect(second.ms).toBeLessThan(first.ms / 2);
  });

  it('waits for Telegram when one Ctrl-C arrives twice, as under npm start', { timeout: 60_000 }, async () => {
    const { dir, server } = await busy('slow', { SIGINT_TWICE: '1' });
    expect(await server.stop('SIGINT'), server.err()).toMatchObject({ code: 0, signal: null });
    expect(server.out()).toMatch(/SECOND SIGINT[^]*DISCONNECTED/);
    expect(leftInLog(dir)).toBe(0);
  });

  it('closes the database all the same when leaving Telegram fails', { timeout: 60_000 }, async () => {
    const { dir, server } = await busy('fails');
    expect(await server.stop(), server.err()).toMatchObject({ code: 0, signal: null });
    expect(leftInLog(dir)).toBe(0);
  });

  it('leaves the one file complete when nothing is open or under way', { timeout: 60_000 }, async () => {
    const dir = folder();
    const server = await serve(dir);
    await server.api('/settings', CHANGE);
    expect(await server.stop('SIGINT'), server.err()).toMatchObject({ code: 0, signal: null });
    expect(leftInLog(dir)).toBe(0);
  });

  it('ends cleanly at a signal that comes before it listens', { timeout: 60_000 }, async () => {
    const dir = folder();
    const killed = await serve(dir);
    await killed.api('/settings', CHANGE);
    await killed.kill();
    expect(leftInLog(dir)).toBeGreaterThan(0);

    const early = await launch(dir, 'nowhere', {}, { SIGNAL_BEFORE_LISTEN: '1' });
    expect(await early.exit, early.err()).toEqual({ code: 0, signal: null });
    expect(leftInLog(dir)).toBe(0);
    expect(early.out()).not.toContain('database :');
  });
});

const SEEDS = ['invented_quay', 'invented_pier', 'invented_mole'];

/** The server with the real telegram.ts over the invented library client. It may join channels, which is off by default. */
const withLibrary = (dir: string, env: NodeJS.ProcessEnv, config: object = {}) =>
  serve(dir, 'nowhere', { telegram: { maxRequestsPerSecond: 1000, joinPublicChannels: true }, ...config }, { REAL: 'telegram', ...env });

/** What the fake library was asked, and whether it was connected to, from the moment the server began to leave it. */
const afterLeaving = (out: string) => out.slice(out.indexOf('TG DISCONNECT')).split('\n').filter((line) => /^TG (ASKED|CONNECT)/.test(line));

/** What the next start says of a run that the stop broke off in its walk. */
async function expectBrokenOff(dir: string, runId: string) {
  const next = await serve(dir);
  expect((await next.api(`/runs/${runId}`)).run).toMatchObject({ status: 'failed', error: MESSAGE });
  // Nothing was stored as a result of the stop, such as a channel that failed.
  expect((await next.events(runId)).filter((e) => e.level === 'warn')).toEqual([]);
  expect(partStates(dir, runId)).toEqual(['incomplete', 'incomplete']);
  await next.end();
}

describe('a stop breaks off every job (#284)', () => {
  it.each([
    // The request that waits is answered while Telegram is being left, and the library asks on.
    ['is slow to be left', { LIBRARY: 'slow', HOLD_READ: '2' }, false],
    // The pause is over while Telegram is still being left.
    ['has just asked for a pause', { LIBRARY: 'slow', PAUSE_READ: '2' }, false],
    // The request breaks off with the connection, and a page holds the stop up.
    ['is left at once while a request of a page stays open', { LIBRARY: 'at-once', HOLD_READ: '2' }, true],
    // Joining changes the user's account.
    ['says while it is left that a channel has to be joined first', { LIBRARY: 'slow', HOLD_JOIN: 'invented_quay' }, false],
  ])('asks Telegram nothing more and connects no more, where it %s', { timeout: 60_000 }, async (_name, env, page) => {
    const dir = folder();
    const server = await withLibrary(dir, env);
    const runId = await startRun(server, SEEDS);
    await server.printed('TG HELD');
    if (page) {
      server.api('/telegram/search?q=harbour').catch(() => {});
      await server.printed('TG ASKED contacts.Search');
    }
    expect(await server.stop(), server.err()).toMatchObject({ code: 0, signal: null });
    expect(afterLeaving(server.out())).toEqual([]);
    await expectBrokenOff(dir, runId);
  });

  it('connects no more for a request of a page, which asks Telegram again after it was left', { timeout: 60_000 }, async () => {
    const server = await withLibrary(folder(), { LIBRARY: 'at-once', HOLD_SEARCH: 'quay' });
    // One search after the other, each connecting first if need be.
    const answer = server.api('/planner/seeds', { keywords: ['quay', 'pier'] });
    answer.catch(() => {});
    await server.printed('TG HELD');
    expect(await server.stop(), server.err()).toMatchObject({ code: 0, signal: null });
    expect(server.out()).toContain('TG DISCONNECT');
    expect(afterLeaving(server.out())).toEqual([]);
  });

  it('asks a model nothing more, and ends no run, when the answer it waited for comes after the signal', { timeout: 60_000 }, async () => {
    const model = await fakeModelServer();
    const dir = folder();
    const config = { llm: { baseUrl: model.url, maxConcurrency: 1 }, jev: { maxPostsPerRequest: 1 } };
    // Telegram that never answers when it is left holds the stop up.
    const server = await serve(dir, 'nowhere', config, { REAL: 'llm', DISCONNECT: 'never' });
    const runId = await startRun(server);
    await model.holds();
    server.signal('SIGTERM');
    await server.printed('DISCONNECTING');
    model.answer();
    expect(await server.exited(), server.err()).toMatchObject({ code: 0, signal: null });
    expect(model.asked()).toEqual(['jev']);
    await expectBrokenOff(dir, runId);
  });

  it('begins no next step of a refresh, and the next start marks the step under way', { timeout: 90_000 }, async () => {
    const dir = folder();
    // The first walk reads three channels, and the refresh is broken off in its second.
    const server = await withLibrary(dir, { LIBRARY: 'at-once', HOLD_READ: '5' });
    const walk = await ended(server, await startRun(server, SEEDS, 'nothing'));
    const chosen = await server.api(`/selections/${walk.selectionId}/selections`, { criteria: { topicStatement: 'Tides' } });
    await ended(server, chosen.runId);
    const { refreshId } = await server.api(`/collections/${walk.collectionId}/refresh`, {});
    await server.printed('TG HELD');
    server.api('/telegram/search?q=harbour').catch(() => {});
    await server.printed('TG ASKED contacts.Search');
    expect(await server.stop(), server.err()).toMatchObject({ code: 0, signal: null });

    const next = await serve(dir);
    const { steps } = await next.api(`/refreshes/${refreshId}`);
    expect(steps.map((s: any) => [s.kind, s.state, s.error, s.runId === null])).toEqual([
      ['walk', 'failed', MESSAGE, false],
      ['selection', 'waiting', null, true],
      ['selection', 'waiting', null, true],
    ]);
    await next.end();
  });

  it('still answers a page’s request that was sent before the signal, and stores what it stores', { timeout: 60_000 }, async () => {
    const model = await fakeModelServer({ refuses: true });
    const dir = folder();
    const server = await serve(dir, 'nowhere', { llm: { baseUrl: model.url } }, { REAL: 'llm', DISCONNECT: 'slow' });
    // A key is stored before it is tried, and taken away again when it is refused.
    const answer = server.api('/setup/openrouter', { apiKey: 'sk-or-refused' });
    await model.holds();
    const stopped = server.stop();
    await server.printed('DISCONNECTING');
    model.answer();
    expect(await answer).toMatchObject({ ok: false });
    expect(await stopped, server.err()).toMatchObject({ code: 0, signal: null });

    const d = new DatabaseSync(path.join(dir, 'db.sqlite'), { readOnly: true });
    expect(JSON.stringify(d.prepare('SELECT * FROM settings').all())).not.toContain('sk-or-refused');
    d.close();
  });
});

describe('sole use of the database', () => {
  const setting = "INSERT OR REPLACE INTO settings VALUES ('a', 'b')";

  it.each([
    ['is done', () => {}, true],
    ['fails', () => { throw new Error('no luck'); }, 'no luck'],
  ])('is given back when the work %s', (_name, ending, expected) => {
    // A new file, which this connection has not read since it got its write-ahead log.
    const file = path.join(folder(), 'db.sqlite');
    const d = openUpToDate(file);
    const use = () => {
      try {
        return withSoleUse(d, () => {
          d.exec(setting);
          ending();
        });
      } catch (err) {
        return (err as Error).message;
      }
    };
    expect(use()).toBe(expected);
    const code = `new (require('node:sqlite').DatabaseSync)(${JSON.stringify(file)}).exec(${JSON.stringify(setting)})`;
    const other = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
    d.close();
    expect(other.status, other.stderr).toBe(0);
  });
});

/** The three runs of the frozen database that say "running". */
const INTERRUPTED = ['run_m9jpaqo0q52b36po', 'run_m9s9xuo0p4mjph0z', 'run_m9tpdpc0fbxq55cq'];
const RECORDED = path.join(root, 'tests', 'recorded', 'api');

type Answers = Map<string, any>;

/**
 * The recorded files with everything written out: the recorder puts `sameAs` for an answer it gave
 * before and an id for a list entry it wrote before. By "file: url".
 */
function writtenOut(dir: string): Answers {
  const files = readTree(dir);
  const answers: Answers = new Map();
  const entries = new Map<string, Map<string, unknown>>();
  // A file that shows what changed after a deletion refers back to the run's first file.
  for (const name of Object.keys(files).sort((a, b) => Number(a.startsWith('after-')) - Number(b.startsWith('after-')))) {
    const before = name.startsWith('after-digest-delete/runs/') ? entries.get(name.slice('after-digest-delete/'.length)) : undefined;
    const written = new Map(before);
    entries.set(name, written);
    const whole = (list: string, items: unknown[]) =>
      items.map((item: any) => {
        if (typeof item !== 'object') return written.get(`${list} ${item}`) ?? item;
        if (item?.id !== undefined) written.set(`${list} ${item.id}`, item);
        return item;
      });
    for (const [url, answer] of Object.entries<any>(JSON.parse(files[name]!))) {
      if (answer.sameAs !== undefined) {
        const at = answer.sameAs.includes(': ') ? answer.sameAs : `${name}: ${answer.sameAs}`;
        answers.set(`${name}: ${url}`, answers.get(at));
        continue;
      }
      const { body } = answer;
      answers.set(`${name}: ${url}`, {
        ...answer,
        body: Array.isArray(body)
          ? whole('events', body)
          : body && typeof body === 'object'
            ? Object.fromEntries(Object.entries(body).map(([k, v]) => [k, Array.isArray(v) ? whole(k, v) : v]))
            : body,
      });
    }
  }
  return answers;
}

/** A copy of an answer in which each of the three runs is failed, wherever it appears. */
function failed(value: any): any {
  if (Array.isArray(value)) return value.map(failed);
  if (value === null || typeof value !== 'object') return value;
  const copy = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, failed(v)]));
  return INTERRUPTED.includes(value.id) ? { ...copy, status: 'failed', phase: 'failed', error: MESSAGE } : copy;
}

describe('the recorded answers after a real start', () => {
  it('differ only in the three runs that the server was stopped under', { timeout: 90_000 }, async () => {
    const dir = folder();
    const frozen = buildFrozenDb(dir);
    frozen.close();
    fs.renameSync(frozen.file, path.join(dir, 'db.sqlite'));
    await (await serve(dir)).end();

    const out = path.join(dir, 'answers');
    const recorder = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/record-answers.ts', path.join(dir, 'db.sqlite'), out, '--without-added-fields'], { encoding: 'utf8' });
    expect(recorder.status, recorder.stderr).toBe(0);

    const got = writtenOut(out);
    const want = writtenOut(RECORDED);
    // A run's events are two more, so the recorder asked for those after other ids.
    const eventsAfter = /^(.*runs\/(run_\w+)\.json: GET \/api\/runs\/\w+\/events)\?after=(.+)$/;
    let checked = 0;
    for (const [key, answer] of got) {
      const [, full, runId, after] = eventsAfter.exec(key) ?? [];
      if (!INTERRUPTED.includes(runId!)) continue;
      const all = got.get(full!)!.body as { id: number }[];
      expect(answer.body, key).toEqual(all.filter((e) => e.id > (Number(after) || 0)));
      got.delete(key);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(12);
    for (const key of want.keys()) if (INTERRUPTED.includes(eventsAfter.exec(key)?.[2] ?? '')) want.delete(key);

    const changed = new Set<string>();
    expect([...got.keys()].sort()).toEqual([...want.keys()].sort());
    for (const [key, recorded] of want) {
      const answer = got.get(key);
      let expected = failed(recorded);
      const runId = INTERRUPTED.find((id) => key.endsWith(`: GET /api/runs/${id}/events`));
      // Only while the run is there: a deleted project takes its events with it.
      if (runId && recorded.body.length > 0) {
        const added = answer.body.slice(recorded.body.length);
        expect(added, key).toMatchObject([
          { type: 'error', level: 'error', message: MESSAGE },
          { type: 'error', level: 'error', message: MESSAGE, data: { digestId: null } },
        ]);
        expected = { ...recorded, body: [...recorded.body, ...added] };
      }
      expect(answer, key).toEqual(expected);
      if (JSON.stringify(expected) !== JSON.stringify(recorded)) for (const id of INTERRUPTED) if (JSON.stringify(recorded).includes(id)) changed.add(`${key.split(/[/:]/)[0]} ${id}`);
    }
    // Where the difference shows. One of the three had a digest to delete, and only one is in a
    // project that is still there after another project was deleted first.
    const [judging, , atTheEnd] = INTERRUPTED;
    expect([...changed].sort()).toEqual(
      [
        ...['lists.json', 'projects.json', 'runs'].flatMap((where) => INTERRUPTED.map((id) => `${where} ${id}`)),
        `after-digest-delete ${atTheEnd}`,
        `after-project-delete ${judging}`,
      ].sort(),
    );
  });
});
