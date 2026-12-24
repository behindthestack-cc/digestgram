import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import { wholeWords } from './helpers/wholeWords.js';

/**
 * A question about 160 dense posts, with models that behave as the real ones did (#130): 2 to 4 findings
 * for a post, up to 19,000 tokens of thinking inside the room of the answer, answers that are cut off and
 * answers that are empty because the thinking took all of it. Which request misbehaves is planned by the
 * posts it holds, and the clock is fixed, so that every run does the same.
 */

vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 15, 12) }));

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

type Asked = Record<string, any>;

const hash = (...of: unknown[]) => parseInt(createHash('sha256').update(JSON.stringify(of)).digest('hex').slice(0, 8), 16);
const words = (seed: number) => Array.from({ length: 110 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number) => Array.from({ length: 80 }, (_, i) => ({ text: `Statement ${from + i}: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0), beta: posts(1000) },
};

/** What was paid, what each post was read by, and what didn't fit. */
let paid = 0;
let answeredPosts: string[] = [];
let brokenOff = { readers: 0, empty: 0, reconciler: 0 };
let grouped: number[] = [];

const reply = (model: string, req: string, output: number, text: string, maxTokens?: number) => {
  const usage = { inputTokens: Math.round(req.length / 3), outputTokens: output, costUsd: (req.length / 3 + output * 4) / 1_000_000 };
  paid += usage.costUsd;
  return { model, usage, text, ...(maxTokens ? { cutOff: { maxTokens } } : {}) };
};

/**
 * A request with this post and more than 8 posts is longer than its room: the thinking takes all of it,
 * or leaves too little for the findings. Its halves have at most 8 posts and are answered.
 */
const THINKS = new Map([
  ['Statement 3:', 19_000],
  ['Statement 1040:', 15_500],
]);

function reader(model: string, user: string, room: number) {
  const req = JSON.parse(user) as Asked;
  const findings = req.posts.flatMap((p: Asked) =>
    Array.from({ length: 2 + (hash(p.text) % 3) }, (_, i) => ({
      post: p.post,
      quote: wholeWords(p.text, 20 + i * 90, 100 + i * 90),
      translation: `tr ${p.text.slice(0, 12)} ${i}`,
      values: { Who: `speaker ${hash(p.text, i) % 30}`, Side: hash(p.text, i) % 2 ? 'for' : 'against' },
    })),
  );
  // Real thinking about one request took between 1,000 and 19,000 tokens, whatever the request's size.
  const long = req.posts.length > 8 ? req.posts.find((p: Asked) => THINKS.has(p.text.slice(0, p.text.indexOf(':') + 1))) : undefined;
  const thinking = long ? THINKS.get(long.text.slice(0, long.text.indexOf(':') + 1))! : 1000;
  const output = thinking + findings.length * 170;
  if (thinking >= room) {
    brokenOff.empty++;
    return reply(model, user, room, '', room);
  }
  const text = JSON.stringify({ findings });
  if (output > room) {
    brokenOff.readers++;
    return reply(model, user, room, text.slice(0, Math.floor((text.length * (room - thinking)) / (findings.length * 170))), room);
  }
  answeredPosts.push(...req.posts.map((p: Asked) => p.text));
  return reply(model, user, output, text);
}

/** Groups findings in pairs; a request with much to group thinks so long that nothing is left now and then. */
function reconciler(model: string, system: string, user: string, room: number) {
  const req = JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!) as Asked;
  // The check of the groups: of every set the last finding is said to differ.
  if (req.sets) return reply(model, user, 2000, JSON.stringify({ sets: req.sets.map((s: Asked) => ({ set: s.set, same: s.findings.slice(1, -1).map((f: Asked) => f.finding) })) }));
  const format = system.split('Answer with JSON only: ')[1]!;
  const entries = (req.findings ?? req.groups ?? []) as Asked[];
  const last = format.startsWith('{"sections"') && !format.includes('"groups"');
  if (!last && entries.length > 80) {
    brokenOff.reconciler++;
    return reply(model, user, room, '{"groups":[[1,2],[3', room);
  }
  const numbers = entries.map((e) => e.finding ?? e.group);
  if (req.findings && !last) grouped.push(...numbers);
  const out = format.startsWith('{"names"')
    ? { names: [] }
    : last
      ? { sections: [{ title: 'Positions', statements: req.groups.slice(0, 20).map((g: Asked) => ({ text: 'They differ.', findings: g.findings.slice(0, 2) })) }] }
      : format.startsWith('{"groups":[[2,5]]')
        ? { groups: [] }
        : { groups: Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => [numbers[2 * i], numbers[2 * i + 1]]) };
  return reply(model, user, 2000, JSON.stringify(out));
}

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  app = (await import('../src/server/api.js')).buildApp();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    // The walk's digest has its readers on the same model; they are not what this is about.
    if (opts.model === 'test/reader' && !opts.system!.startsWith('You are the filtering editor')) return reader(opts.model, opts.user, opts.maxTokens!);
    if (opts.model === 'test/reconciler') return reconciler(opts.model, opts.system!, opts.user, opts.maxTokens!);
    return fallback(opts);
  });
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return res.json() as T;
};

describe('a question about 160 dense posts', () => {
  // A walk and a question about some 400 findings take 2 to 3 seconds alone, and more beside other work:
  // too close to the usual limit of 5.
  it('ends with every post read and a written answer, halving what didn’t fit and paying no post twice', { timeout: 20_000 }, async () => {
    const project = db.createProject({
      name: 'Harbour',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
      seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
      settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
    });
    const selectionId = (await waitForRun(db, (await startRun(project.id)).runId)).selectionId!;
    // The walk wrote a digest, whose readers were this fake too.
    paid = 0;
    answeredPosts = [];
    brokenOff = { readers: 0, empty: 0, reconciler: 0 };
    grouped = [];
    const started = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, {
      question: 'Who speaks about the wall, and for or against it?',
      columns: [
        { name: 'Who', type: 'text' },
        { name: 'Side', type: 'list', values: ['for', 'against'] },
      ],
    });
    const run = await waitForRun(db, started.runId);
    expect(run.status, run.error ?? '').toBe('done');

    const { analysis } = await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${started.analysisId}`);
    expect(analysis).toMatchObject({ status: 'finished', posts: 160, postsRead: 160 });
    expect(analysis.answer!.sections[0]!.statements.length).toBeGreaterThan(0);
    // No group holds both sides.
    for (const group of analysis.answer!.groups) expect(group.values!.find((v) => v.column === 'Side')!.values).toHaveLength(1);

    // The models did misbehave in each way, or this would prove nothing.
    expect(brokenOff).toEqual({ readers: 1, empty: 1, reconciler: 9 });
    // Every post is in exactly one answer that could be used.
    expect(answeredPosts).toHaveLength(160);
    expect(new Set(answeredPosts).size).toBe(160);
    const { findings } = await call<{ findings: FindingView[] }>('GET', `/api/analyses/${started.analysisId}/findings`);
    expect(findings.length).toBeGreaterThanOrEqual(320);
    expect(grouped.length).toBeGreaterThanOrEqual(findings.length);
    expect(run.stats.cost.totalUsd).toBeCloseTo(paid, 8);
  });
});
