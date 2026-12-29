import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { RunSummary } from '../src/shared/types.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';
import { appOf } from './helpers/appOf.js';

/** A new selection with other criteria or another model: what Jev is asked, what is reused, what it costs (#88). */

const KEY = 'sk-or-invented-test-key-000000000000';
const PRICE = { prompt: '0.00000015', completion: '0' };

// Posts of invented text. Each one is different, so that the prefilter keeps them all.
const english = ['harbour', 'ledger', 'timber', 'orchard', 'signal', 'tariff', 'glacier', 'archive', 'vessel', 'council', 'quarry', 'meadow'];
const russian = ['гавань', 'причал', 'тариф', 'архив', 'совет', 'карьер', 'ледник', 'паром', 'бюджет', 'фонарь', 'хлопок', 'пенсия'];
const persian = ['بندرگاه', 'اسکله', 'تعرفه', 'بایگانی', 'شورا', 'معدن', 'یخچال', 'کشتی', 'بودجه', 'فانوس', 'پنبه', 'مستمری'];
const text = (words: string[], n: number) =>
  Array.from({ length: 18 }, (_, i) => words[(n * 7 + i * (n + 3)) % words.length]).join(' ') + ` ${n}`;
const posts = (words: string[], from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ text: text(words, from + i), views: 1000 }));

const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta'), gamma: channel('3', 'gamma', 'Gamma') },
  similar: { alpha: [], beta: [], gamma: [] },
  posts: {
    alpha: posts(english, 1, 10),
    beta: posts(russian, 100, 9),
    gamma: posts(persian, 200, 9),
  },
};

/** How a model counts tokens: a different length of characters for each script. */
function tokensOf(s: string): number {
  let t = 0;
  for (const c of s) {
    const code = c.codePointAt(0)!;
    t += code >= 0x0600 && code <= 0x06ff ? 1 / 1.7 : code >= 0x0400 && code <= 0x04ff ? 1 / 2.3 : 1 / 4.1;
  }
  return Math.round(t);
}

interface Asked {
  model: string;
  state: { digest_topic: string; excluded_from_digest: string; posts: { id: string; channel: string; text: string }[] };
  questions: Record<string, unknown>;
}
let asked: Asked[] = [];
let failWhen: (req: Asked, index: number) => Error | null = () => null;
let hangFrom = Infinity;
/** How many times the usual tokens the endpoint charges. */
let charged = 1;

let db: Pipeline['db'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let walkSelection: string;
let secrets: typeof import('../src/server/secrets.js');
/** Walks the invented channels once more, into a collection of its own, and returns the run. */
let walk: () => Promise<string>;

beforeAll(async () => {
  fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig([['maxPostsPerRequest: 30', 'maxPostsPerRequest: 4']]));
  delete process.env.OPENROUTER_API_KEY;
  let startRun: Pipeline['startRun'];
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  app = appOf(registerRuns, registerNewSelection, registerAnalyses, registerSelections);
  secrets = await import('../src/server/secrets.js');
  secrets.setSecret('llm.apiKey', KEY);

  vi.stubGlobal('fetch', async (url: string) => {
    const data = String(url).includes('decisions')
      ? [{ id: 'typesafe/jev-1.14', name: 'Jev 1.14', pricing: PRICE }, { id: 'typesafe/jev-1.16', name: 'Jev 1.16', pricing: PRICE }]
      : [];
    return new Response(JSON.stringify({ data }), { status: 200 });
  });

  const fake = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts) => {
    const req = opts as unknown as Asked;
    const index = asked.push(req) - 1;
    if (index >= hangFrom) return new Promise(() => {});
    const failure = failWhen(req, index);
    if (failure) throw failure;
    const res = await fake(opts);
    const inputTokens = Math.round(charged * tokensOf(JSON.stringify(req.state) + JSON.stringify(req.questions)));
    return { ...res, usage: { inputTokens, outputTokens: 0, costUsd: inputTokens * Number(PRICE.prompt) } };
  });

  walk = async () => {
    setWorld(world);
    const project = db.createProject({
      name: 'Harbours',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
      seeds: Object.values(world.channels).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
    });
    const { runId } = await startRun(project.id);
    await waitForRun(db, runId);
    return runId;
  };
  walkSelection = db.selectionOfRun(await walk());
});

afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  asked = [];
  failWhen = () => null;
  hangFrom = Infinity;
  charged = 1;
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};
const preview = async (body: object, from = walkSelection) =>
  (await call<{ preview: SelectionPreview }>('POST', `/api/selections/${from}/preview`, body)).body.preview;

async function start(body: object, from = walkSelection) {
  const res = await call<{ runId: string; selectionId: string; error?: string }>('POST', `/api/selections/${from}/selections`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body;
}
async function make(body: object, from = walkSelection): Promise<{ runId: string; selectionId: string; run: RunSummary }> {
  const started = await start(body, from);
  return { ...started, run: await waitForRun(db, started.runId) };
}

/** The `channel|text` of every post that was sent. */
const sent = () => asked.flatMap((r) => r.state.posts.map((p) => `${p.channel}|${p.text}`)).sort();
const keptByPrefilter = (selectionId: string) => db.listPosts(selectionId, { stage: 'prefilter' });
const expected = () => keptByPrefilter(walkSelection).map((p) => `${p.channelTitle}|${p.text}`).sort();

const B = { criteria: { topicStatement: 'Ferry timetables only' } };
const A = { criteria: { topicStatement: 'Harbour news' } };

describe('changed criteria', () => {
  let first: string;

  it('ask every post that passed the prefilter, exactly once', async () => {
    const made = await make(B);
    first = made.selectionId;
    expect(made.run.status).toBe('done');
    expect(sent()).toEqual(expected());
    expect(new Set(asked.map((r) => r.state.digest_topic))).toEqual(new Set(['Ferry timetables only']));
    expect(db.selectionStatus(made.selectionId)).toBe('finished');
  });

  it('ask nothing when the same criteria are applied again', async () => {
    const again = await make(B);
    const fromB = await make(B, first);
    expect(asked).toEqual([]);
    expect(again.run.stats.cost.totalUsd).toBe(0);
    expect(fromB.run.stats.cost.totalUsd).toBe(0);
  });

  it('ask nothing when going back to earlier criteria', async () => {
    const back = await make(A, first);
    expect(asked).toEqual([]);
    expect(back.run.status).toBe('done');
    expect(db.listPosts(back.selectionId).map((p) => p.jev?.relevance)).toEqual(db.listPosts(walkSelection).map((p) => p.jev?.relevance));
  });

  it('leave the selection they started from as it was', async () => {
    expect(db.listPosts(walkSelection).every((p) => p.jev === null || p.jev.reason !== 'jev_error')).toBe(true);
    expect(db.selectionSnapshot(walkSelection)!.criteria.topicStatement).toEqual({ origin: 'recorded', recorded: 'Harbour news' });
  });
});


type StoredPost = ReturnType<typeof keptByPrefilter>[number];
const C = (n: string) => ({ criteria: { topicStatement: `Criteria ${n}` } });
const answered = (selectionId: string) => keptByPrefilter(selectionId).filter((p) => p.jev && p.jev.reason !== 'jev_error');
const runEvents = (runId: string) => db.listEvents(runId).map((e) => e.message).join('\n');
const total = () => expected().length;

/** A finished selection with the walk's verdicts and a snapshot of its own; the posts `unanswered` says so of have no answer. */
function planted(change: (snapshot: SelectionSnapshot) => void, unanswered: (post: StoredPost, index: number) => boolean = () => false): string {
  const snapshot = db.selectionSnapshot(walkSelection)!;
  change(snapshot);
  const id = db.createSelection(db.selectionRecord(walkSelection)!.collectionId, snapshot);
  db.getDb()
    .prepare('INSERT INTO selection_posts SELECT ?, post_id, prefilter, prefilter_reason, jev_json FROM selection_posts WHERE selection_id = ?')
    .run(id, walkSelection);
  const forget = db.getDb().prepare('UPDATE selection_posts SET jev_json = NULL WHERE selection_id = ? AND post_id = ?');
  for (const p of keptByPrefilter(id).filter(unanswered)) forget.run(id, p.id);
  db.finishSelection(id);
  return id;
}

describe('each part of the question', () => {
  it('asks again for another coverage, other filter rules and another model, and nothing for thresholds or grouping', async () => {
    for (const change of [{ criteria: { coverage: ['Timetables'] } }, { criteria: { filterRules: ['no adverts'] } }, { model: 'typesafe/jev-1.16' }]) {
      asked = [];
      const made = await make(change);
      expect(made.run.status).toBe('done');
      expect(sent()).toHaveLength(total());
    }
    asked = [];
    await make({ relevanceThreshold: 0.99, minSignal: 0.99 });
    expect(asked).toEqual([]);
  });

  it('applies the new thresholds to the new answers and to reused ones', async () => {
    const made = await make({ ...B, relevanceThreshold: 0.99 });
    expect(asked).toEqual([]);
    expect(db.listPosts(made.selectionId).every((p) => p.jev?.keep !== true)).toBe(true);
    expect(made.run.stats.funnel.postsAfterJev).toBe(0);
  });

  it('is what was sent, so blanks that the form drops don’t make it another one', async () => {
    const source = planted((snapshot) => {
      snapshot.criteria.topicStatement = { origin: 'recorded', recorded: 'Harbour news ' };
      snapshot.criteria.filterRules = { origin: 'recorded', recorded: [' Drop adverts', ''] };
    }, (_, i) => i === 0);
    const { settings } = await preview({}, source);
    const asTheFormSendsThem = { criteria: { topicStatement: 'Harbour news', coverage: [], filterRules: ['Drop adverts'] }, model: settings.model };
    expect((await preview({ ...asTheFormSendsThem, askAgain: true }, source)).ask).toMatchObject({ posts: 1, reused: total() - 1 });
  });
});

describe('the estimate', () => {
  it('says the number of requests that are then sent, and a cost within 20%', async () => {
    const change = C('estimated');
    const p = await preview(change);
    expect(p.ask!.posts).toBe(total());
    expect(p.ask!.requests).toBe(Math.ceil(total() / 4));
    const { run } = await make(change);
    expect(asked).toHaveLength(p.ask!.requests);
    expect(run.stats.estimate).toMatchObject({ posts: total(), requests: p.ask!.requests, reused: 0 });
    for (const estimated of [p.ask!.costUsd!, run.stats.estimate!.costUsd!]) {
      expect(Math.abs(estimated - run.stats.cost.totalUsd) / run.stats.cost.totalUsd).toBeLessThan(0.2);
    }
  });

  it('asks nothing and costs nothing when the answers are there', async () => {
    const p = await preview(B);
    expect(p.ask).toMatchObject({ posts: 0, requests: 0, costUsd: 0, reused: total(), blocked: null });
    expect(p.differences).toEqual(['Topic changed']);
    expect((await preview({ relevanceThreshold: 0.3 })).ask).toBeNull();
  });

  it('says that the price is unknown rather than 0', async () => {
    const p = await preview({ model: 'some/other-model', ...C('unpriced') });
    expect(p.ask!.costUsd).toBeNull();
    expect(p.ask!.posts).toBe(total());
  });

  it('says what is missing without a key, lets what needs no request go on', async () => {
    secrets.setSecret('llm.apiKey', null);
    try {
      expect((await preview(C('keyless'))).ask!.blocked).toContain('No OpenRouter key');
      const refused = await call<{ error: string }>('POST', `/api/selections/${walkSelection}/selections`, C('keyless'));
      expect(refused.status).toBe(400);
      expect(refused.body.error).toContain('No OpenRouter key');
      expect((await make(B)).run.status).toBe('done');
    } finally {
      secrets.setSecret('llm.apiKey', KEY);
    }
    expect(asked).toEqual([]);
  });
});

describe('the cost', () => {
  const offBy = (estimated: number, run: RunSummary) => Math.abs(estimated - run.stats.cost.totalUsd) / run.stats.cost.totalUsd;

  // The walk was charged for all three languages together, so what it cost doesn't give the answer away.
  it.each([['English', 'Alpha'], ['Russian', 'Beta'], ['Persian', 'Gamma']])('is estimated within 20% for %s posts alone, those of %s', async (language, title) => {
    const source = planted((s) => (s.criteria.topicStatement = { origin: 'recorded', recorded: `Only ${language}` }), (p) => p.channelTitle === title);
    const { ask } = await preview({ askAgain: true }, source);
    const { run } = await make({ askAgain: true }, source);
    expect(new Set(asked.flatMap((r) => r.state.posts.map((p) => p.channel)))).toEqual(new Set([title]));
    expect(offBy(ask!.costUsd!, run)).toBeLessThan(0.2);
  });

  it('is learnt from what the walk was charged, also when nobody recorded all it asked', async () => {
    charged = 1.7;
    const selectionId = db.selectionOfRun(await walk());
    const snapshot = db.selectionSnapshot(selectionId)!;
    snapshot.jev.maxCharsPerPost = { origin: 'unknown' };
    snapshot.criteria.topicStatement = { origin: 'reconstructed', reconstructed: 'Harbour news', from: 'the project' };
    db.getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), selectionId);

    const p = await preview(C('dear'), selectionId);
    const { run } = await make(C('dear'), selectionId);
    expect(offBy(p.ask!.costUsd!, run)).toBeLessThan(0.2);
  });
});

const failure = (message = `echo ${KEY} ${world.posts.alpha![0]!.text}`) => new llm.LlmError(`OpenRouter 400: ${message}`, 400);
const noLeaks = (runId: string) => {
  const everything = runEvents(runId) + JSON.stringify(db.getRun(runId));
  expect(everything).not.toContain(KEY);
  for (const post of world.posts.alpha!) expect(everything).not.toContain(post.text.slice(0, 40));
};

const brokeOff = async (selectionId: string) => (await call<{ selection: { brokeOff: boolean } }>('GET', `/api/selections/${selectionId}`)).body.selection.brokeOff;

describe('failures', () => {
  it('leaves the posts of a failed batch without an answer, goes on, and asks only for them again', async () => {
    failWhen = (_, i) => (i === 1 ? failure() : null);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const made = await make(C('one fails'));
    expect(made.run.status).toBe('done');
    expect(db.selectionStatus(made.selectionId)).toBe('incomplete');
    expect(answered(made.selectionId)).toHaveLength(total() - 4);
    // The filtering ran to its end: a gap, not a broken-off job.
    expect(await brokeOff(made.selectionId)).toBe(false);
    noLeaks(made.runId);
    expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
    log.mockRestore();

    const p = await preview({ askAgain: true }, made.selectionId);
    expect(p.ask).toMatchObject({ posts: 4, requests: 1, reused: total() - 4, why: null });
    asked = [];
    failWhen = () => null;
    const again = await make({ askAgain: true }, made.selectionId);
    expect(sent()).toHaveLength(4);
    expect(db.selectionStatus(again.selectionId)).toBe('finished');
    expect(answered(again.selectionId)).toHaveLength(total());
  });

  it('fails the run with a sentence when every batch fails', async () => {
    failWhen = () => new llm.LlmError(`OpenRouter 401: ${KEY}`, 401);
    const made = await make(C('all fail'));
    expect(made.run.status).toBe('failed');
    expect(made.run.error).toContain('refused the key');
    expect(made.run.error).toContain('Ask again');
    expect(db.selectionStatus(made.selectionId)).toBe('incomplete');
    noLeaks(made.runId);
  });

  it('never looks finished when every request fails for the few posts that are asked again (#93)', async () => {
    failWhen = (_, i) => (i === 1 ? failure() : null);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const made = await make(C('four left'));
    failWhen = () => failure();
    const again = await make({ askAgain: true }, made.selectionId);
    log.mockRestore();
    expect(again.run.status).toBe('failed');
    expect(answered(again.selectionId)).toHaveLength(total() - 4);
    expect(await brokeOff(again.selectionId)).toBe(true);
  });

  it('calls a selection broken off when a stored answer can’t be read (#93)', async () => {
    const id = planted(() => {}, (_, i) => i === 0);
    db.getDb().prepare("UPDATE selection_posts SET jev_json = '{' WHERE selection_id = ? AND prefilter = 'keep' AND jev_json IS NULL").run(id);
    expect(await brokeOff(id)).toBe(true);
  });

  it('keeps the answers that came when it is cancelled halfway, and reuses them', async () => {
    const run: { id?: string } = {};
    failWhen = (_, i) => {
      if (i === 1) void call('POST', `/api/runs/${run.id}/cancel`);
      return null;
    };
    const started = await start(C('cancel'));
    run.id = started.runId;
    const ended = await waitForRun(db, started.runId);
    expect(ended.status).toBe('cancelled');
    expect(db.selectionStatus(started.selectionId)).toBe('incomplete');
    expect(await brokeOff(started.selectionId)).toBe(true);
    const kept = answered(started.selectionId).length;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(total());
    expect(ended.stats.cost.totalUsd).toBeGreaterThan(0);

    asked = [];
    failWhen = () => null;
    const next = await make(C('cancel'));
    expect(sent()).toHaveLength(total() - kept);
    expect(next.run.stats.estimate).toMatchObject({ reused: kept });
  });

  it('loses at most what was on its way when the server stops halfway', async () => {
    hangFrom = 2;
    const started = await start(C('stop'));
    await vi.waitFor(() => expect(answered(started.selectionId)).toHaveLength(8));
    const { failInterruptedRuns } = await import('../src/server/atStart.js');
    failInterruptedRuns();
    expect(db.getRun(started.runId)!.status).toBe('failed');
    expect(db.selectionStatus(started.selectionId)).toBe('incomplete');

    hangFrom = Infinity;
    asked = [];
    const next = await make(C('stop'));
    expect(sent()).toHaveLength(total() - 8);
    expect(db.selectionStatus(next.selectionId)).toBe('finished');
  });
});

describe('a job that ends early', () => {
  it('has the prefilter’s verdicts even when it is cancelled at once, so that asking again can finish it', async () => {
    const { startSelectionJob } = await import('../src/server/selections/job.js');
    const { cancelRun } = await import('../src/server/runs.js');
    const { readSource } = await import('../src/server/selections/source.js');
    const settings = { ...readSource(walkSelection)!.start.settings, model: 'invented/at-once' };
    const job = startSelectionJob(walkSelection, settings);
    if (!job.ok) throw new Error(job.error);
    cancelRun(job.runId);
    expect((await waitForRun(db, job.runId)).status).toBe('cancelled');
    expect(asked).toEqual([]);

    const again = await make({ askAgain: true }, job.selectionId);
    expect(sent()).toEqual(expected());
    expect(db.selectionStatus(again.selectionId)).toBe('finished');
  });
});

describe('a digest from a selection with other criteria', () => {
  it('is about those, and names the model that answered', async () => {
    const { selectionId } = await make({ ...B, relevanceThreshold: 0, minSignal: 0 });
    vi.mocked(llm.chat).mockClear();
    const { status, body } = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
    expect(status).toBe(202);
    const run = await waitForRun(db, body.runId);
    expect(run).toMatchObject({ kind: 'digest', status: 'done', stats: { models: { jev: 'typesafe/jev-1.14' } } });
    const writer = vi.mocked(llm.chat).mock.calls.map(([o]) => o).find((o) => o.model === 'test/writer')!;
    expect(writer.user).toContain('Ferry timetables only');
    expect(writer.user).not.toContain('Harbour news');
  });
});

describe('a walk', () => {
  it('doesn’t repeat what the endpoint says about a failed request either', async () => {
    failWhen = (_, i) => (i === 0 ? failure() : null);
    const runId = await walk();
    expect(runEvents(runId)).toMatch(/Jev batch 1\/\d+ failed: OpenRouter refused the request \(status 400\)/);
    noLeaks(runId);
  });
});

describe('a selection whose question nobody recorded', () => {
  let old: string;

  beforeAll(() => {
    // As a converted run of an earlier release: the topic was reconstructed.
    old = planted((snapshot) => {
      snapshot.criteria.topicStatement = { origin: 'reconstructed', reconstructed: 'Harbour news', from: 'the project' };
    });
  });

  it('is copied for free while only thresholds change', async () => {
    const made = await make({ relevanceThreshold: 0.3 }, old);
    expect(made.run.status).toBe('done');
    expect(asked).toEqual([]);
  });

  it('has everything asked again as soon as one post has to be, and says why', async () => {
    const id = db.getDb().prepare(`SELECT post_id FROM selection_posts WHERE selection_id = ? AND jev_json IS NOT NULL LIMIT 1`).get(old)!.post_id!;
    db.getDb()
      .prepare('UPDATE selection_posts SET jev_json = ? WHERE selection_id = ? AND post_id = ?')
      .run(JSON.stringify({ relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_refusal' }), old, id);
    // Nothing of the old selection counts; nobody else asked under these values yet.
    const fresh = await preview({ askAgain: true, criteria: { topicStatement: 'Harbour news!' } }, old);
    expect(fresh.ask).toMatchObject({ posts: total(), refusedBefore: 1 });
    expect(fresh.ask!.why).toContain('didn’t record');
    expect(asked).toEqual([]);
  });
});
