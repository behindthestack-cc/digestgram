import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { PostRecord } from '../src/shared/types.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';

/** A new selection with other prefilter rules (#91). Jev is asked only about posts it hasn't answered. */

const SHORT = 'Quay closed until noon.'; // 19 letters, under the usual 40
const long = (subject: string) => `The harbour authority decided on Tuesday that ${subject} will change from the first of March.`;
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: [], beta: [] },
  posts: {
    alpha: [
      { text: long('the tariff of the eastern quay'), views: 900 },
      { text: long('the dredging plan of the basin'), views: 300 },
      { text: SHORT, views: 100 },
      { text: 'Bridge open.', views: 100 },
      { text: `Sponsored: ${long('the price of a berth')}`, views: 100 },
    ],
    beta: [
      { text: long('the tariff of the eastern quay'), views: 50 },
      { text: long('the ferry timetable for the islands'), views: 20 },
    ],
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let source: string;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { buildApp } = await import('../src/server/api.js');
  const { getConfig } = await import('../src/server/config.js');
  app = buildApp();
  const secrets = await import('../src/server/secrets.js');
  secrets.setSecret('llm.apiKey', 'sk-invented');
  getConfig().prefilter.adPatterns = ['(?i)sponsored'];
  setWorld(world);
  const project = db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
    seeds: Object.values(world.channels).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const { runId } = await startRun(project.id);
  await waitForRun(db, runId);
  source = db.selectionOfRun(runId);
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};
const rules = (prefilter: object) => ({ prefilter });
const preview = async (body: object = {}, from = source) =>
  (await call<{ preview: SelectionPreview }>('POST', `/api/selections/${from}/preview`, body)).body.preview;

/** The texts Jev was asked about since `before`. */
const asked = (before: number) =>
  vi
    .mocked(llm.decide)
    .mock.calls.slice(before)
    .flatMap(([opts]) => (opts.state as { posts: { text: string }[] }).posts.map((p) => p.text))
    .sort();

async function make(body: object, from = source) {
  const before = vi.mocked(llm.decide).mock.calls.length;
  const res = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${from}/selections`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  await waitForRun(db, res.body.runId);
  return { id: res.body.selectionId, asked: asked(before) };
}

const stored = (id: string) =>
  db
    .listPosts(id)
    .map((p: PostRecord) => `${p.channelTgId} ${p.text} ${p.prefilter} ${p.prefilterReason} ${p.jev?.keep ?? null}`)
    .sort();

describe('the form', () => {
  it('starts with the rules of the selection it starts from', async () => {
    const p = await preview();
    expect(p.settings.prefilter).toMatchObject({ minTextLength: 40, adPatterns: ['(?i)sponsored'], nearDuplicateThreshold: 0.78 });
    expect(p.ruleOrigins.minTextLength).toBe('recorded');
    expect(p.rules).toBeNull();
    expect(p.ask).toBeNull();
  });
});

describe('loosening a rule', () => {
  it('shows what it lets in, by the rule that dropped it, and asks Jev exactly for that', async () => {
    const before = vi.mocked(llm.decide).mock.calls.length;
    const p = await preview(rules({ minTextLength: 10 }));
    expect(vi.mocked(llm.decide).mock.calls.length).toBe(before);
    expect(p.rules).toMatchObject({ letIn: [{ reason: 'too_short', count: 2 }], dropped: [], wouldAsk: 2 });
    expect(p.rules!.letIn[0]!.examples.map((e) => e.text).sort()).toEqual(['Bridge open.', SHORT]);
    expect(p.ask!.posts).toBe(2);

    const made = await make(rules({ minTextLength: 10 }));
    expect(made.asked).toEqual(['Bridge open.', SHORT]);
    expect(db.listPosts(made.id).filter((x) => x.jev?.keep)).toHaveLength(p.posts.kept + 2);
  });

  it('asks only for the posts without an answer anywhere in the collection', async () => {
    const wide = await make(rules({ minTextLength: 10 }));
    const narrow = await make(rules({ minTextLength: 50 }), wide.id);
    expect(narrow.asked).toEqual([]);
    const again = await make(rules({ minTextLength: 10 }), narrow.id);
    expect(again.asked).toEqual([]);
    expect(stored(again.id)).toEqual(stored(wide.id));
  });

  it('lets in adverts when their pattern is switched off', async () => {
    const made = await make(rules({ dropAdPatterns: false }));
    expect(made.asked).toEqual([`Sponsored: ${long('the price of a berth')}`]);
  });
});

describe('tightening a rule', () => {
  it('asks for nothing and says by which rule posts go', async () => {
    const p = await preview(rules({ minViews: 200 }));
    expect(p.rules!.wouldAsk).toBe(0);
    expect(p.rules!.dropped.map((d) => [d.reason, d.count])).toEqual([['low_views', 1]]);
    const made = await make(rules({ minViews: 200 }));
    expect(made.asked).toEqual([]);
    expect(db.listPosts(made.id).find((x) => x.text === long('the ferry timetable for the islands'))!.prefilterReason).toBe('low_views');
  });

  it('keeps the verdicts of the walk when a rule is changed back', async () => {
    const made = await make(rules({ minTextLength: 40 }));
    expect(made.asked).toEqual([]);
    expect(stored(made.id)).toEqual(stored(source));
  });
});

describe('the near-duplicate threshold', () => {
  it('is applied over the collection in the order of reading', async () => {
    const p = await preview(rules({ nearDuplicateThreshold: 0.3 }));
    expect(p.rules!.dropped.map((d) => d.reason)).toContain('near_duplicate');
  });
});

describe('the snapshot', () => {
  it('records the rules that were applied', async () => {
    const made = await make(rules({ minViews: 30 }));
    const { prefilter, startedFrom } = db.selectionSnapshot(made.id)!;
    expect(startedFrom).toEqual({ origin: 'recorded', recorded: source });
    expect(prefilter.minViews).toEqual({ origin: 'recorded', recorded: 30 });
    expect(prefilter.minTextLength).toEqual({ origin: 'recorded', recorded: 40 });
    expect(prefilter.simhashBits).toEqual({ origin: 'recorded', recorded: 64 });
  });
});

describe('advertising patterns', () => {
  const start = (patterns: string[]) => call<{ error: string }>('POST', `/api/selections/${source}/selections`, rules({ adPatterns: patterns }));
  const check = (patterns: string[]) => call<{ error: string }>('POST', `/api/selections/${source}/preview`, rules({ adPatterns: patterns }));

  it('names a broken one with its line and its error', async () => {
    for (const res of [await check(['sponsored', '', '(unclosed']), await start(['sponsored', '', '(unclosed'])]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/line 3.*Unterminated group/s);
    }
  });

  it('stops one that takes forever, and the server goes on answering', async () => {
    const slow = '(?:[a-z ]+)+#';
    const started = Date.now();
    for (const res of [await check(['sponsored', slow]), await start(['sponsored', slow])]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/line 2.*too long/s);
    }
    expect(Date.now() - started).toBeLessThan(30_000);
    expect((await call('GET', `/api/selections/${source}`)).status).toBe(200);
  });
});

describe('a rule that today’s code can’t do', () => {
  it('is named, and the numbers that are applied are the ones it can', async () => {
    const { appliedRules } = await import('../src/server/selections/prefiltering.js');
    const snapshot = structuredClone(db.selectionSnapshot(source)!);
    snapshot.prefilter.simhashBits = { origin: 'recorded', recorded: 128 };
    snapshot.prefilter.linkOnlyMinLetters = { origin: 'recorded', recorded: 5 };
    const { rules: applied, notes } = appliedRules(snapshot, (await preview()).settings.prefilter);
    expect(applied).toMatchObject({ simhashBits: 64, linkOnlyMinLetters: 5 });
    expect(notes.join(' ')).toContain('128');
  });
});

describe('a collection for which Jev was switched off', () => {
  it('judges with other rules without asking, and keeps every post that passes', async () => {
    const { getConfig } = await import('../src/server/config.js');
    getConfig().jev.enabled = false;
    try {
      const { runId } = await startRun(db.listProjects()[0]!.id);
      await waitForRun(db, runId);
      const off = db.selectionOfRun(runId);
      const made = await make(rules({ minTextLength: 10 }), off);
      expect(made.asked).toEqual([]);
      const kept = db.listPosts(made.id).filter((x) => x.prefilter === 'keep');
      expect(kept.every((x) => x.jev?.keep)).toBe(true);
      expect(kept.map((x) => x.text)).toContain(SHORT);
      expect(db.selectionSnapshot(made.id)!.jev.enabled).toEqual({ origin: 'recorded', recorded: false });
    } finally {
      getConfig().jev.enabled = true;
    }
  });
});
