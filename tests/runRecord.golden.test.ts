import fs from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, asks, broken, call, llm, madeOf, refresh, tg } from './helpers/refreshApp.js';
import { ask, ended, goOn, message, portProject, QUESTION, report, telegram, walk } from './helpers/refreshWorld.js';
import { expectRecord, made, watchRuns } from './helpers/runRecord.js';
import { getDb } from '../src/server/sqlite.js';
import { wholeApp } from './helpers/wholeApp.js';

asks(wholeApp);

/**
 * The record of every kind of run but the digest of “Run now” (run.ledger.golden.test.ts): row and events, word for word.
 * Run and capture the whole file, not one test with -t: the posts are numbered through all tests, and the estimated
 * cost of a question depends on how many digits their numbers have, so that test alone doesn't match its goldens.
 */

const telegramSays: { fail: boolean; none: boolean; during: (() => void | Promise<void>) | null } = { fail: false, none: false, during: null };
vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '11' : '12' }),
    readBlock: async (_channel: unknown, _postId: number, { limit }: { limit: number }) => {
      await telegramSays.during?.();
      if (telegramSays.fail) {
        const { CommentsError } = await import('../src/server/comments/port.js');
        throw new CommentsError('login');
      }
      if (telegramSays.none) return { count: 0, comments: [], offsetRank: 0, length: 0, lastId: null, older: false };
      const comment = { msgId: 900, date: 1_790_000_000, text: 'A good day for the harbour.', reactions: 0, replyTo: null, place: 1, sender: { kind: 'admin' as const } };
      const person = { ...comment, msgId: 901, text: 'Nobody asked the fishers.', place: 2, sender: { kind: 'commenter' as const, hash: Buffer.from('h1') } };
      return { count: 2, comments: limit ? [person, comment] : [], offsetRank: 0, length: 2, lastId: 900, older: false };
    },
  }),
}));

/** While Jev is asked about the criteria of a project with a walk topic of its own. */
const secondQuestion: { during?: () => Promise<void> } = {};
let commentJev: 'answers' | 'fails' | 'free' = 'answers';
/** The moment the walk of “Run now” is stored as finished, before what follows it. */
const walked: { then?: () => void } = {};
/** While the prices of a question's models are asked for. */
const pricesAsked: { during?: () => Promise<unknown> } = {};
beforeAll(async () => {
  watchRuns(getDb());
  getDb().function('walk_is_finished', () => (walked.then?.(), null));
  getDb().exec("CREATE TEMP TRIGGER walk_finished AFTER UPDATE OF status ON main.collections WHEN NEW.status = 'finished' BEGIN SELECT walk_is_finished(); END");
  // One request at a time, so that the order of the events is the order of the work.
  const file = process.env.CONFIG_PATH!;
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('maxConcurrency: 4', 'maxConcurrency: 1'));
  expect((await import('../src/server/config.js')).loadConfig().llm.maxConcurrency).toBe(1);
  const decide = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (o: any) => {
    const usage = { inputTokens: 400, outputTokens: 10, costUsd: o.state.comments && commentJev === 'free' ? 0 : 0.0001 };
    if (o.state.comments) {
      await broken.during?.('comments');
      if (commentJev === 'fails') throw new Error('Jev broke on purpose');
      const answers = Object.fromEntries(Object.keys(o.questions).map((k) => [k, k.startsWith('stance') ? { type: 'choice', choice: 'oppose', confidence: 0.8 } : { type: 'noul', noul: 0.1 }]));
      return { answers, model: 'typesafe/jev-1.14', usage } as never;
    }
    if (Object.keys(o.questions).some((k) => k.startsWith('help_'))) {
      await broken.during?.('check');
      return { answers: Object.fromEntries(o.state.posts.map((p: any) => [`help_${p.id}`, { type: 'noul', noul: 0.9 }])), model: 'typesafe/jev-1.14', usage } as never;
    }
    const said: any = await decide(o);
    if (o.state.digest_topic?.startsWith('tides')) {
      Object.keys(said.answers).filter((k) => k.startsWith('rel_')).forEach((k, i) => i % 2 && (said.answers[k].noul = 0.1));
      await secondQuestion.during?.();
    }
    return said;
  });
  const list = vi.mocked(llm.listModels).getMockImplementation()!;
  vi.mocked(llm.listModels).mockImplementation(async (force) => (await pricesAsked.during?.(), list(force)));
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (o: any) => {
    const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.002 };
    if (o.system?.includes('search words')) return { model: o.model, usage, text: '{"words":["harbour"]}' } as never;
    if (o.system?.includes('Two readings of the same question')) return { model: o.model, usage, text: JSON.stringify({ sections: [{ title: 'News', statements: [{ text: 'Something changed.', findings: [] }] }] }) } as never;
    return chat(o);
  });
});
afterEach(async () => {
  // Also after a failure, so that one difference fails one test.
  delete made.then;
  delete secondQuestion.during;
  delete walked.then;
  delete pricesAsked.during;
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  await call('POST', '/api/scope-check/settings', { automatic: false, automaticDigest: false });
  telegramSays.fail = false;
  telegramSays.none = false;
  telegramSays.during = null;
  commentJev = 'answers';
});

/**
 * A post dated from one instant. `message` reads the clock for each post, so two of the same age could
 * be a second apart: then their order, and with it the estimated cost of a question, differs.
 */
const NOON = Date.parse('2026-03-14T12:00:00Z') / 1000;
const dated = (id: number, text: string, hoursAgo = id) => ({ ...message(id, text, hoursAgo), date: NOON - hoursAgo * 3600 });
beforeEach(() => {
  for (const c of telegram.channels) c.posts = c.posts.map((p) => dated(p.id, p.text));
});

const same = (name: string, runId: string) => expectRecord(getDb(), name, runId);
const start = async (url: string, body: object = {}) => {
  const res = await call<any>('POST', url, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body as { runId: string } & Record<string, string>;
};
const cancel = (runId: string) => call('POST', `/api/runs/${runId}/cancel`);
/** The second request of this kind breaks, and only it: then what was read or judged isn't all there was. */
const failSecond = (at: string) => {
  let asked = 0;
  broken.during = (what) => {
    if (what === at && ++asked === 2) throw new Error('one request broke on purpose');
  };
};
/** Cancels the run when the model or Telegram is asked. */
const cancelAt = (at: string, runId: () => string) => {
  broken.during = async (what) => {
    if (what === at) await cancel(runId());
  };
};
const running = () => getDb().prepare("SELECT id FROM runs WHERE status = 'running'").get()!.id as string;
/** What a question would add: its run, its analysis and the calls of a chat model. */
const askedSoFar = () => ({
  ...(getDb().prepare('SELECT (SELECT count(*) FROM runs) AS runs, (SELECT count(*) FROM analyses) AS analyses').get() as { runs: number; analyses: number }),
  chats: vi.mocked(llm.chat).mock.calls.length,
});
const run = async (name: string, url: string, body: object = {}) => {
  const started = await start(url, body);
  await ended(started.runId);
  same(name, started.runId);
  return started;
};
/** The newest run of these, which can start a moment after the one it belongs to. */
const newest = (where: string) =>
  vi.waitFor(() => {
    const row = getDb().prepare(`SELECT id FROM runs WHERE ${where} ORDER BY rowid DESC`).get();
    expect(row).toBeDefined();
    return row!.id as string;
  }, { timeout: 10_000 });
/** Steps of a refresh that are recorded; the others say what the same job says by itself. */
const KEPT = ['refresh-walk', 'refresh-digest', 'refresh-same-channels-walk'];
/** Read in two parts, where QUESTION is read in one. */
const IN_PARTS = { ...QUESTION, partChars: 1000 };
const GATE = { criteria: { coverage: ['the gate'] }, name: 'Gate' };

describe('the record of a run', () => {
  it('of a selection', async () => {
    const { selectionId } = await walk();
    await run('selection', `/api/selections/${selectionId}/selections`, GATE);
    const other = { criteria: { coverage: ['the tide'] }, name: 'Tide' };
    cancelAt('jev', running);
    await run('selection-cancelled', `/api/selections/${selectionId}/selections`, other);
    broken.during = null;
    broken.at = 'jev';
    await run('selection-fails', `/api/selections/${selectionId}/selections`, { criteria: { coverage: ['the pilots'] }, name: 'Pilots' });
  });

  it('of a merge and a combination', async () => {
    const one = await walk();
    telegram.channels[1]!.posts.push(dated(4, report(9)));
    const two = await walk(one.projectId);
    await run('combine', '/api/combine', { first: one.selectionId, second: two.selectionId, operation: 'both', names: ['A', 'B'] });
    const collections = [{ id: one.collectionId, name: 'One' }, { id: two.collectionId, name: 'Two' }];
    await run('merge', `/api/projects/${one.projectId}/merge`, { collections });
    const { cancelRun } = await import('../src/server/runs.js');
    // made.then runs inside the insert of the run's row, before its job is under way, where no request can arrive.
    made.then = (runId) => queueMicrotask(() => cancelRun(runId));
    await run('merge-cancelled-at-once', `/api/projects/${one.projectId}/merge`, { collections });
  });

  it('of a question, its answer alone and written again', async () => {
    const { selectionId } = await walk();
    const { analysisId } = await run('question', `/api/selections/${selectionId}/analyses`, QUESTION);
    await run('rewrite', `/api/analyses/${analysisId}/rewrite`);
    broken.at = 'reconciler';
    const stuck = await run('question-fails-writing', `/api/selections/${selectionId}/analyses`, QUESTION);
    broken.at = null;
    await run('answer', `/api/analyses/${stuck.analysisId}/answer`);
    broken.at = 'reader';
    const unread = await run('question-fails-reading', `/api/selections/${selectionId}/analyses`, IN_PARTS);
    broken.at = null;
    failSecond('reader');
    await run('missing-parts', `/api/analyses/${unread.analysisId}/missing-parts`);
    cancelAt('reader', running);
    await run('question-cancelled', `/api/selections/${selectionId}/analyses`, QUESTION);
  });

  it('of a trial', async () => {
    const { selectionId } = await walk();
    failSecond('reader');
    await run('trial', `/api/selections/${selectionId}/trials`, { ...IN_PARTS, draw: 0 });
  });

  it('of comments fetched and judged', async () => {
    const { selectionId } = await walk();
    const url = `/api/selections/${selectionId}/comments`;
    const { setSecret } = await import('../src/server/secrets.js');
    failSecond('comments');
    await run('comments', url, { perPost: 50, total: 500 });
    broken.during = null;
    commentJev = 'fails';
    await run('comments-unjudged', url);
    commentJev = 'answers';
    setSecret('llm.apiKey', '');
    const set = await run('comments-without-key', url);
    setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    await run('judgement', `/api/comments/${set.commentSetId}/judgement`);
    telegramSays.none = true;
    await run('comments-none', url);
    telegramSays.none = false;
    telegramSays.fail = true;
    await run('comments-fail', url);
    telegramSays.fail = false;
    telegramSays.during = async () => void (await cancel(running()));
    await run('comments-cancelled', url);
    telegramSays.during = null;
    commentJev = 'free';
    await run('comments-for-nothing', url);
  });

  it('of a scope check, of a question and of criteria', async () => {
    const { selectionId } = await walk();
    const ofPort = { question: 'Who speaks of the port?', columns: [] };
    await run('scope-check', `/api/selections/${selectionId}/scope-checks`, ofPort);
    await call('POST', '/api/scope-check/settings', { automatic: true, automaticDigest: true });
    const digest = await start(`/api/selections/${selectionId}/digests`);
    await ended(digest.runId);
    const check = await newest("kind = 'scope_check' AND json_extract(stats_json, '$.scopeCheckAbout') = 'criteria'");
    await ended(check);
    same('digest', digest.runId);
    same('scope-check-of-criteria', check);
    cancelAt('check', () => getDb().prepare("SELECT id FROM runs WHERE kind = 'scope_check' AND status = 'running'").get()!.id as string);
    const { runId } = await start(`/api/selections/${selectionId}/analyses`, { question: 'Who speaks of the tide?', columns: [] });
    await ended(runId);
    const cancelled = await newest("kind = 'scope_check' AND rowid > (SELECT rowid FROM runs WHERE id = '" + check + "')");
    await ended(cancelled);
    same('scope-check-cancelled', cancelled);
  });

  it('of a walk that runs a prompt or nothing', async () => {
    const projectId = await portProject();
    await run('walk-nothing', `/api/projects/${projectId}/runs`, { thenRun: 'nothing' });
    const prompt = (await call<any>('POST', '/api/prompts', { name: 'Quay', values: QUESTION })).body.prompt.id;
    await run('walk-prompt', `/api/projects/${projectId}/runs`, { thenRun: prompt });
    // Its question goes on in a run of its own. What is cancelled below is the only run going on.
    await ended(await newest("kind = 'question'"));
    telegram.during = async () => void (await cancel(running()));
    await run('walk-cancelled', `/api/projects/${projectId}/runs`, { thenRun: 'nothing' });
    delete telegram.during;
    // The seed isn't found, so the walk itself breaks off and its reading ends with the run.
    vi.mocked(tg.resolveChannel).mockRejectedValueOnce(new Error('No public channel named @alpha.'));
    await run('walk-fails', `/api/projects/${projectId}/runs`, { thenRun: 'digest' });
    broken.during = async (what) => void (what === 'jev' && (await app.inject({ method: 'DELETE', url: `/api/prompts/${prompt}` })));
    await run('walk-prompt-deleted', `/api/projects/${projectId}/runs`, { thenRun: prompt });
    // Cancelled once the walk is done, with its prompt gone too: what is told is the cancel, since
    // the run doesn't get as far as looking for the prompt.
    const another = (await call<any>('POST', '/api/prompts', { name: 'Gate', values: QUESTION })).body.prompt.id;
    broken.during = async (what) => void (what === 'jev' && (await app.inject({ method: 'DELETE', url: `/api/prompts/${another}` })));
    const { cancelRun } = await import('../src/server/runs.js');
    walked.then = () => cancelRun(running());
    await run('walk-prompt-cancelled', `/api/projects/${projectId}/runs`, { thenRun: another });
    // Cancelled later, while the prompt is about to be asked: nothing is started or paid for.
    broken.during = null;
    const third = (await call<any>('POST', '/api/prompts', { name: 'Mole', values: QUESTION })).body.prompt.id;
    walked.then = () => (pricesAsked.during = () => cancel(running()));
    const before = askedSoFar();
    await run('walk-prompt-cancelled-late', `/api/projects/${projectId}/runs`, { thenRun: third });
    expect(askedSoFar()).toEqual({ ...before, runs: before.runs + 1 });
  });

  it('of a walk with a topic of its own', async () => {
    const { body } = await call<any>('POST', '/api/projects', {
      name: 'Tides',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'tides', coverage: ['the tide'], sections: ['What happened'], sourceNote: '', filterRules: [] },
      walkTopic: { topicStatement: 'harbour life', coverage: ['ports'] },
      seeds: [{ tgId: '11', username: 'alpha', title: 'Alpha', participants: 5000 }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 9, maxSimilarPerChannel: 5, language: 'en' },
    });
    const url = `/api/projects/${body.project.id}/runs`;
    await run('walk-topic', url, { thenRun: 'nothing' });
    secondQuestion.during = async () => void (await cancel(running()));
    await run('walk-topic-cancelled', url, { thenRun: 'nothing' });
  });

  it('of a digest that is cancelled or fails', async () => {
    const { selectionId } = await walk();
    cancelAt('digest-reader', running);
    await run('digest-cancelled', `/api/selections/${selectionId}/digests`);
    broken.during = null;
    broken.at = 'writer';
    await run('digest-fails', `/api/selections/${selectionId}/digests`);
  });

  it('of the steps of a refresh and a change answer', async () => {
    const first = await walk();
    await ask(first.selectionId);
    await start(`/api/selections/${first.selectionId}/digests`).then((d) => ended(d.runId));
    telegram.channels[1]!.posts.push(message(9, report(9), 0));
    for (const [name, choice] of [['refresh', {}], ['refresh-same-channels', { channels: 'same' }]] as const) {
      const before = (getDb().prepare('SELECT max(rowid) AS n FROM runs').get() as any).n;
      let view = await refresh(first.collectionId, choice);
      while (view.state === 'asking') view = await goOn(view);
      expect(view.state, JSON.stringify(view.steps)).toBe('done');
      for (const { id, kind } of getDb().prepare('SELECT id, kind FROM runs WHERE rowid > ? ORDER BY rowid').all(before) as any[]) if (KEPT.includes(`${name}-${kind}`)) same(`${name}-${kind}`, id);
      if (name === 'refresh') await run('change-answer', `/api/analyses/${madeOf(view, 'analysis')}/news/answer`);
    }
    telegram.during = async () => void (await cancel(running()));
    const stopped = await refresh(first.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    same('refresh-walk-cancelled', await newest("kind = 'walk'"));
  });

  // The last one: its job never goes on, as when a server is stopped.
  it('of a scope check under which the server was stopped', async () => {
    const { selectionId } = await walk();
    const asked = new Promise<void>((resolve) => {
      broken.during = (what) => (what === 'check' ? (resolve(), new Promise(() => {})) : undefined);
    });
    await call('POST', '/api/scope-check/settings', { automatic: true });
    const { runId } = await start(`/api/selections/${selectionId}/analyses`, { question: 'Who speaks of the net?', columns: [] });
    await ended(runId);
    await asked;
    const check = await newest("kind = 'scope_check' AND status = 'running'");
    (await import('../src/server/atStart.js')).failInterruptedRuns();
    same('scope-check-interrupted', check);
  });
});
