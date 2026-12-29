import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { numbersSent, staged, writes } from '../fixtures/staged.js';
import type { AnalysisView, FindingView } from '../../src/shared/questions.js';
import type { CostRange } from '../../src/shared/questionForm.js';
import { wholeWords } from '../helpers/wholeWords.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * The written answer of a question (#106), through the HTTP API with a fake model gateway: when the
 * reconciler is asked, what it gets, what is stored, and what happens when it goes wrong.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 900'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

const usage = { inputTokens: 1000, outputTokens: 300, costUsd: 0.001 };
type Asked = Record<string, any>;
const bodyOf = (user: string): Asked => JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!);

let reader: (req: Asked) => unknown;
let reconciler: (req: Asked) => unknown;
let readerCalls: Asked[] = [];
let reconcilerCalls: Asked[] = [];

const goodReader = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: `tr ${p.post}`, values: { Side: 'for', Who: 'council' } })),
});
const goodReconciler = (req: Asked) => ({
  sections: [{ title: 'Positions', statements: [{ text: 'They are for it.', findings: req.findings.map((f: Asked) => f.finding) }] }],
  groups: [],
  names: [],
});

const words = (seed: number) => Array.from({ length: 14 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ text: `Statement: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0, 14), beta: posts(100, 9) },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../../src/server/api/runs.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
  const { registerCombine } = await import('../../src/server/combined/routes.js');
  app = appOf(registerRuns, registerQuestions(noCheck), registerFindings, registerCombine, registerDeletion);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const answer = opts.model === 'test/reader' ? reader : opts.model === 'test/reconciler' || opts.model === 'test/writer' ? (req: Asked) => staged(req, reconciler) : null;
    if (!answer) return fallback(opts);
    const req = bodyOf(opts.user);
    (answer === reader ? readerCalls : reconcilerCalls).push(req);
    const given = await answer(req);
    return { model: opts.model, usage, text: typeof given === 'string' ? given : JSON.stringify(given) };
  });
});

beforeEach(() => {
  reader = goodReader;
  reconciler = goodReconciler;
  readerCalls = [];
  reconcilerCalls = [];
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

let count = 0;
let selectionId = '';
let projectId = '';
beforeAll(async () => {
  const project = db.createProject({
    name: `Harbour ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  projectId = project.id;
});
beforeAll(async () => {
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  selectionId = run.selectionId!;
});

const COLUMNS = [
  { name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] },
  { name: 'Who', description: 'who says it', type: 'text' },
];

async function start(selection = selectionId, more: object = {}) {
  const res = await call<{ runId: string; analysisId: string; error?: string }>('POST', `/api/selections/${selection}/analyses`, { question: 'Who is for the wall?', columns: COLUMNS, ...more });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body;
}
async function ask(selection?: string, more?: object) {
  const res = await start(selection, more);
  return { ...res, run: await waitForRun(db, res.runId) };
}
const writeAnswer = (id: string) => call<{ runId: string; error?: string }>('POST', `/api/analyses/${id}/answer`);
const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;

/** Every third finding is made up, so that it is unverified. */
const partlyMadeUp = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({ post: p.post, quote: p.post % 3 === 0 ? 'never said by anyone' : wholeWords(p.text, 0, 20), translation: 't', values: { Side: 'for', Who: 'x' } })),
});

describe('the written answer of a question', () => {
  it('is written in the same job from the verified findings, which have the numbers of the table', async () => {
    reader = partlyMadeUp;
    const { run, analysisId } = await ask();
    expect(run.status, run.error ?? '').toBe('done');
    const findings = await findingsOf(analysisId);
    expect(findings.map((f) => f.number)).toEqual(findings.map((_, i) => i + 1));
    const verified = findings.filter((f) => f.verified).map((f) => f.number);
    expect(verified.length).toBeLessThan(findings.length);
    expect(writes(reconcilerCalls)).toHaveLength(1);
    expect(numbersSent(writes(reconcilerCalls)[0]!)).toEqual(verified);
    expect(writes(reconcilerCalls)[0]!.posts).toEqual({ read: findings.length, withFindings: verified.length });

    const analysis = await analysisOf(analysisId);
    expect(analysis).toMatchObject({
      status: 'finished',
      answer: { model: 'test/reconciler', sections: [{ title: 'Positions', statements: [{ findings: verified, takenOut: 0 }] }] },
    });
    expect(analysis.answer!.groups.flatMap((g) => g.findings)).toEqual(verified);
    // The grouping request and the one that writes.
    expect(analysis.answer!.costUsd).toBeCloseTo(2 * usage.costUsd, 6);
    expect(analysis.costUsd).toBeCloseTo((readerCalls.length + 2) * usage.costUsd, 6);
    expect(run.stats.cost.totalUsd).toBeCloseTo(analysis.costUsd, 6);
  });

  it('is not asked for when no finding is verified, and the analysis is finished', async () => {
    reader = () => ({ findings: [{ post: 1, quote: 'never said', translation: 't', values: {} }] });
    const { run, analysisId } = await ask();
    expect(run.status, run.error ?? '').toBe('done');
    expect(reconcilerCalls).toEqual([]);
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished', answer: { model: null, sections: [] } });
  });

  it('is written from what is there when a part failed, and the analysis stays incomplete', async () => {
    reader = (req) => (req.posts[0].channel === 'Beta' ? 'broken' : goodReader(req));
    const { run, analysisId } = await ask();
    expect(run.status, run.error ?? '').toBe('done');
    const analysis = await analysisOf(analysisId);
    expect(analysis.parts.some((p) => p.state === 'failed')).toBe(true);
    expect(analysis).toMatchObject({ status: 'incomplete', answer: { model: 'test/reconciler' } });
    // It has its answer: there is nothing to write again.
    const refused = await writeAnswer(analysisId);
    expect([refused.status, refused.body.error]).toEqual([409, expect.stringContaining('written already')]);
  });

  it('is not asked for after a cancel, a refused key, or when no part could be read', async () => {
    let runId = '';
    reader = async (req) => {
      await call('POST', `/api/runs/${runId}/cancel`);
      return goodReader(req);
    };
    const started = await start();
    runId = started.runId;
    expect((await waitForRun(db, runId)).status).toBe('cancelled');

    reader = () => {
      throw Object.assign(new Error('OpenRouter refused the key.'), { status: 401 });
    };
    expect((await ask()).run.status).toBe('failed');

    reader = () => 'broken';
    const none = await ask();
    expect(none.run.status).toBe('failed');
    expect(reconcilerCalls).toEqual([]);
    expect(await analysisOf(none.analysisId)).toMatchObject({ status: 'incomplete', answer: null });
    expect((await writeAnswer(none.analysisId)).status).toBe(400);
  });

  it('can be asked for again when the reconciler failed, without paying the readers twice', async () => {
    reconciler = () => 'broken';
    const { run, analysisId } = await ask();
    expect(run.status).toBe('failed');
    expect(run.error).toContain('The answer couldn’t be written');
    const readersAsked = readerCalls.length;
    const before = await findingsOf(analysisId);
    expect(before.length).toBeGreaterThan(0);
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'incomplete', answer: null, postsRead: before.length });

    reconciler = goodReconciler;
    const again = await writeAnswer(analysisId);
    expect(again.status, JSON.stringify(again.body)).toBe(202);
    const second = await waitForRun(db, again.body.runId);
    expect(second.status, second.error ?? '').toBe('done');
    expect(second).toMatchObject({ kind: 'question', analysisId });
    expect(second.stats.cost.totalUsd).toBeCloseTo(2 * usage.costUsd, 6);
    expect(readerCalls).toHaveLength(readersAsked);
    expect(await findingsOf(analysisId)).toEqual(before);
    const analysis = await analysisOf(analysisId);
    expect(analysis).toMatchObject({ status: 'finished', runId: again.body.runId });
    // The first job's grouping and writing requests, each of which got a broken answer twice, and these two.
    expect(analysis.costUsd).toBeCloseTo((readersAsked + 6) * usage.costUsd, 6);

    const refused = await writeAnswer(analysisId);
    expect(refused.status).toBe(409);
    expect(await analysisOf(analysisId)).toEqual(analysis);
  });

  it('uses the reconciler that is set at the time it is asked again, and the snapshot says so', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    const { getConfig } = await import('../../src/server/config.js');
    const cfg = getConfig();
    const before = cfg.llm.reconcilerModel;
    cfg.llm.reconcilerModel = '';
    // Another model than the one the analysis was asked with.
    const writerBefore = cfg.llm.writerModel;
    cfg.llm.writerModel = 'test/writer';
    try {
      reconciler = goodReconciler;
      await waitForRun(db, (await writeAnswer(analysisId)).body.runId);
      expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished', reconciler: 'test/writer' });
    } finally {
      cfg.llm.reconcilerModel = before;
      cfg.llm.writerModel = writerBefore;
    }
  });

  it('is written once when asked for twice at once, and its selection isn’t deleted meanwhile', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    let release = () => {};
    reconciler = (req) => ('posts' in req ? new Promise((resolve) => (release = () => resolve(goodReconciler(req)))) : goodReconciler(req));
    reconcilerCalls = [];
    const [one, two] = await Promise.all([writeAnswer(analysisId), writeAnswer(analysisId)]);
    expect([one.status, two.status].sort()).toEqual([202, 409]);
    await vi.waitFor(() => expect(writes(reconcilerCalls)).toHaveLength(1));
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'running' });
    const deletion = (await call<{ token: string }>('GET', `/api/selections/${selectionId}/deletion`)).body;
    expect((await call('DELETE', `/api/selections/${selectionId}`, { token: deletion.token })).status).toBe(409);
    release();
    await waitForRun(db, (one.status === 202 ? one : two).body.runId);
    expect(writes(reconcilerCalls)).toHaveLength(1);
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished' });
  });

  it('is missing after the server stopped while it was written, and can be asked for', async () => {
    reconciler = () => new Promise(() => {});
    const { runId, analysisId } = await start();
    await vi.waitFor(() => expect(reconcilerCalls).toHaveLength(1));
    const { failInterruptedRuns } = await import('../../src/server/atStart.js');
    failInterruptedRuns(); // what the next start does
    expect(db.getRun(runId)!.status).toBe('failed');
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'incomplete', answer: null });
    reconciler = goodReconciler;
    const again = await writeAnswer(analysisId);
    expect((await waitForRun(db, again.body.runId)).status).toBe('done');
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished' });
  });

  it('keeps no answer when it is cancelled while it is written and more than one request is needed', async () => {
    const { getConfig } = await import('../../src/server/config.js');
    const cfg = getConfig();
    const before = cfg.llm.writerMaxInputChars;
    cfg.llm.writerMaxInputChars = 1500;
    let runId = '';
    reconciler = async () => {
      await call('POST', `/api/runs/${runId}/cancel`);
      return { groups: [], names: [] };
    };
    try {
      const started = await start();
      runId = started.runId;
      expect((await waitForRun(db, runId)).status).toBe('cancelled');
      expect(await analysisOf(started.analysisId)).toMatchObject({ status: 'incomplete', answer: null });
      expect(reconcilerCalls.length).toBeLessThanOrEqual(cfg.llm.maxConcurrency);
    } finally {
      cfg.llm.writerMaxInputChars = before;
    }
  });

  it('can be rebuilt from the snapshot and the stored findings', async () => {
    const { rebuildReconcilerRequests } = await import('../../src/server/questions/rebuild.js');
    const { analysisId } = await ask();
    expect(rebuildReconcilerRequests(analysisId).map((r) => JSON.parse(r.user))).toEqual(reconcilerCalls);

    // The same for findings that need several requests, all but those that put groups together.
    const { getConfig } = await import('../../src/server/config.js');
    const cfg = getConfig();
    const before = { ...cfg.llm, nearDuplicateThreshold: cfg.prefilter.nearDuplicateThreshold };
    cfg.llm.writerMaxInputChars = 2600;
    reconcilerCalls = [];
    reconciler = (req) => (req.posts ? { sections: [{ title: '', statements: [{ text: 'All.', findings: [1] }] }] } : req.values ? { names: [] } : { groups: [] });
    try {
      const { run, analysisId: long } = await ask();
      expect(run.status, run.error ?? '').toBe('done');
      cfg.llm.writerMaxInputChars = before.writerMaxInputChars;
      cfg.prefilter.nearDuplicateThreshold = 0.1;
      const sorted = (of: Asked[]) => of.map((r) => JSON.stringify(r)).sort();
      const merges = reconcilerCalls.filter((r) => r.groups && !r.posts);
      expect(merges.length).toBeGreaterThan(0);
      expect(sorted(rebuildReconcilerRequests(long).map((r) => JSON.parse(r.user)))).toEqual(sorted(reconcilerCalls.filter((r) => !merges.includes(r))));
    } finally {
      cfg.llm.writerMaxInputChars = before.writerMaxInputChars;
      cfg.prefilter.nearDuplicateThreshold = before.nearDuplicateThreshold;
    }
  });

  it('written again is expected on the Claude subscription with the tokens that the dollars count on OpenRouter', async () => {
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    const { analysisId } = await ask(selectionId);
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    const list = vi.spyOn(llm, 'listModels').mockResolvedValue({ chat: [{ id: 'test/reconciler', name: 'r', promptPrice: 1, completionPrice: 1 }], decisions: [] } as never);
    const priced = async () => (await call<CostRange>('GET', `/api/analyses/${analysisId}/rewrite`)).body;
    const open = await priced();
    switchChatModels(true);
    const claude = await priced();
    switchChatModels(false);
    list.mockRestore();
    expect(open.tokens).toBeUndefined();
    expect(claude.costUsd).toBe(0);
    // Claude Code's own 600 tokens a request: those that group, check and write.
    expect(claude.tokens).toBe(Math.round(open.costUsd! * 1e6) + 600 * 3);
  });
});

/** The counts, plainly, from the stored table. */
function countedFromTable(analysisId: string, values: string[]) {
  const rows = db
    .getDb()
    .prepare(
      `SELECT f.post_id, f.values_json, p.channel_tg_id, p.date, c.title FROM findings f
       JOIN collection_posts p ON p.id = f.post_id
       JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? AND f.verified = 1 AND f.excluded = 0`,
    )
    .all(analysisId) as { post_id: number; values_json: string; channel_tg_id: string; date: number; title: string }[];
  const tally = (of: typeof rows) => ({ findings: of.length, posts: new Set(of.map((r) => r.post_id)).size, channels: new Set(of.map((r) => r.channel_tg_id)).size });
  const days = [...new Set(rows.map((r) => new Date(Number(r.date) * 1000).toISOString().slice(0, 10)))].sort();
  return {
    posts: new Set(rows.map((r) => r.post_id)).size,
    perColumn: values.map((value) => ({ value, ...tally(rows.filter((r) => JSON.parse(r.values_json)[0].value === value)) })),
    perChannel: [...new Set(rows.map((r) => r.channel_tg_id))]
      .map((id) => {
        const of = rows.filter((r) => r.channel_tg_id === id);
        const { findings, posts: p } = tally(of);
        return { channel: of[0]!.title, findings, posts: p };
      })
      .sort((a, b) => b.findings - a.findings),
    perDay: days.map((day) => ({ day, ...tally(rows.filter((r) => new Date(Number(r.date) * 1000).toISOString().startsWith(day))) })),
  };
}

describe('writing the answer where the stored parts no longer fit the posts (#210)', () => {
  const REFUSAL = 'The posts of this selection no longer split into the parts that were stored for this question, so its answer can’t be written.';
  const UNFIT = [
    ['one part too many', 'INSERT INTO analysis_parts (analysis_id, number, posts, state) SELECT analysis_id, 99, posts, state FROM analysis_parts WHERE analysis_id = ? AND number = 1'],
    ['a part of another size', 'UPDATE analysis_parts SET posts = posts + 1 WHERE analysis_id = ? AND number = 1'],
  ] as const;
  let combined = '';
  beforeAll(async () => {
    const second = (await waitForRun(db, (await startRun(projectId)).runId)).selectionId!;
    const res = await call<{ runId: string }>('POST', '/api/combine', { first: selectionId, second, operation: 'either', names: ['North', 'South'] });
    combined = (await waitForRun(db, res.body.runId)).selectionId!;
  });

  /** One without an answer, to write it, and one with an answer over a part of the posts, to write it again. */
  async function unfit(broken: string, selection: string, more: object = {}) {
    reconciler = () => 'broken';
    const without = (await ask(selection, more)).analysisId;
    reconciler = goodReconciler;
    reader = (req) => (req.posts[0].channel === 'Beta' ? 'broken' : goodReader(req));
    const answered = (await ask(selection, more)).analysisId;
    reader = goodReader;
    for (const id of [without, answered]) db.getDb().prepare(broken).run(id);
    readerCalls = [];
    reconcilerCalls = [];
    return { without, answered };
  }
  const runs = () => db.getDb().prepare('SELECT COUNT(*) AS n FROM runs').get()!.n;

  it.each(UNFIT)('is refused before a run is made where the models would be told of origins, with %s', async (_, broken) => {
    const { without, answered } = await unfit(broken, combined);
    const before = runs();
    for (const url of [`/api/analyses/${without}/answer`, `/api/analyses/${answered}/rewrite`]) {
      const res = await call<{ error: string }>('POST', url);
      expect([res.status, res.body.error], url).toEqual([400, REFUSAL]);
    }
    expect((await call('GET', `/api/analyses/${answered}/rewrite`))).toEqual({ status: 200, body: { costUsd: null, costHighUsd: null } });
    expect(runs()).toBe(before);
    expect([readerCalls, reconcilerCalls]).toEqual([[], []]);
  });

  it.each(UNFIT)('is done again for a finished question, which read every post, with %s', async (_, broken) => {
    const { analysisId } = await ask(combined);
    const [first] = writes(reconcilerCalls);
    expect(first!.origins).toBeDefined();
    db.getDb().prepare(broken).run(analysisId);
    reconcilerCalls = [];
    const res = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/rewrite`);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const run = await waitForRun(db, res.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(writes(reconcilerCalls).map((r) => r.origins)).toEqual([first!.origins]);
  });

  it.each(UNFIT)('is done as before with hidden origins and without origins, with %s', async (_, broken) => {
    for (const [selection, more] of [[combined, { hideOrigin: true }], [selectionId, {}]] as const) {
      const { without, answered } = await unfit(broken, selection, more);
      for (const url of [`/api/analyses/${without}/answer`, `/api/analyses/${answered}/rewrite`]) {
        const res = await call<{ runId: string }>('POST', url);
        expect(res.status, JSON.stringify(res.body)).toBe(202);
        const run = await waitForRun(db, res.body.runId);
        expect(run.status, run.error ?? '').toBe('done');
      }
      expect(reconcilerCalls.length).toBeGreaterThan(0);
    }
  });
});

describe('the counts the reconciler gets', () => {
  it.each([1, 2, 3, 4, 5])('are those of the stored table, also after exclusions (table %i)', async (seed) => {
    const roll = (...of: unknown[]) => createHash('sha256').update(`${seed}.${JSON.stringify(of)}`).digest()[0]!;
    reader = (req) => ({
      findings: req.posts.flatMap((p: Asked) =>
        Array.from({ length: roll(p.text) % 4 }, (_, i) => ({
          post: p.post,
          quote: roll(p.text, i, 'v') % 5 === 0 ? `made up ${i}` : wholeWords(p.text, i, i + 30),
          translation: `t${i}`,
          values: { Side: ['for', 'against', 'maybe', ''][roll(p.text, i, 's') % 4], Who: 'x' },
        })),
      ),
    });
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    // Excluding by hand comes with #108; here the database is told directly.
    for (const f of await findingsOf(analysisId)) {
      if (roll(f.number, 'x') % 4 === 0) db.getDb().prepare('UPDATE findings SET excluded = 1 WHERE id = ?').run(f.id);
    }
    reconciler = goodReconciler;
    reconcilerCalls = [];
    await waitForRun(db, (await writeAnswer(analysisId)).body.runId);
    const sent = writes(reconcilerCalls)[0]!;
    const expected = countedFromTable(analysisId, ['for', 'against', 'unclear']);
    expect(sent.posts.withFindings).toBe(expected.posts);
    expect(sent.counts.perColumn).toEqual([{ name: 'Side', values: expected.perColumn }]);
    expect([...sent.counts.perChannel].sort((a: Asked, b: Asked) => b.findings - a.findings)).toEqual(expected.perChannel);
    expect(sent.counts.perDay).toEqual(expected.perDay);
  });
});
