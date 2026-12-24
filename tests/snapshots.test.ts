import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultWorld, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { Value } from '../src/server/snapshot.js';

/** What a new run keeps in the snapshots of its collection and selection (#76). */

vi.mock('../src/server/pipeline/walk.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/pipeline/walk.js')>();
  return { walkBubble: vi.fn(actual.walkBubble) };
});

const SECRETS = {
  OPENROUTER_API_KEY: 'sk-invented-key-7f3a',
  TELEGRAM_API_ID: '7654321',
  TELEGRAM_API_HASH: 'invented0hash0invented0hash000000',
  TELEGRAM_PHONE: '+4900000000001',
};
Object.assign(process.env, SECRETS);

/** Small limits, so that Jev needs several requests and cuts posts. */
const LIMITS: [string, string][] = [
  ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 2'],
  ['maxCharsPerPost: 900', 'maxCharsPerPost: 60'],
  ['maxJoinsPerRun: 40', 'maxJoinsPerRun: 7'],
  ['dropForwards: false', 'dropForwards: true'],
  ['languages: []', 'languages: [en]'],
];

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];

async function configure(changes: [string, string][] = LIMITS): Promise<void> {
  const file = path.join(tmp, 'config-snapshots.yaml');
  fs.writeFileSync(file, patchedConfig(changes));
  process.env.CONFIG_PATH = file;
  const { loadConfig } = await import('../src/server/config.js');
  loadConfig();
}

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
});

const BRIEF = {
  description: 'Channels about central banks and payments',
  answers: [],
  keywords: ['central bank'],
  topicStatement: 'Central bank policy and payment regulation',
  coverage: ['Rates', 'Card fees'],
  filterRules: ['Drop posts that sell something'],
};
const SETTINGS = { depth: 2, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' };

function project(seed = 'alpha', tgId = '1') {
  return db.createProject({
    name: 'Finance',
    brief: BRIEF,
    seeds: [{ tgId, username: seed, title: seed, participants: 50_000 }],
    settings: SETTINGS,
  });
}

/** Change the project and the config in every way that reaches a run. */
async function changeEverything(projectId: string): Promise<void> {
  const { patchProject } = await import('../src/server/projects.js');
  patchProject(projectId, {
    brief: { ...BRIEF, topicStatement: 'Gardening', coverage: ['Sowing'], filterRules: ['Drop posts about rates'] },
    seeds: [{ tgId: '9', username: 'other', title: 'Other', participants: 1 }],
    settings: { ...SETTINGS, depth: 0, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 1, maxSimilarPerChannel: 1 },
  });
  await configure([
    ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 7'],
    ['maxCharsPerPost: 900', 'maxCharsPerPost: 20'],
    ['relevanceThreshold: 0.55', 'relevanceThreshold: 0.99'],
    ['model: typesafe/jev-1.14', 'model: typesafe/jev-other'],
    ['askKind: true', 'askKind: false'],
    ['minTextLength: 40', 'minTextLength: 5'],
    ['expandMinKeptPosts: 2', 'expandMinKeptPosts: 9'],
  ]);
}

function snapshotsOfRun(runId: string) {
  return {
    collection: db.collectionSnapshot(db.collectionOfRun(runId))!,
    selection: db.selectionSnapshot(db.selectionOfRun(runId))!,
  };
}

/** The value of something a new run recorded; fails on anything else. */
function rec<T>(value: Value<T>): T {
  if (value.origin !== 'recorded') throw new Error(`not recorded: ${value.origin}`);
  return value.recorded;
}

function recAll<T extends Record<string, Value<unknown>>>(values: T) {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, rec(v)])) as {
    [K in keyof T]: T[K] extends Value<infer V> ? V : never;
  };
}

/** The requests of a walk, made again from the snapshots and the posts the walk stored. */
async function rebuildJevRequests(runId: string): Promise<string[]> {
  const { Prefilter } = await import('../src/server/pipeline/prefilter.js');
  const { buildBatches, buildRequest } = await import('../src/server/pipeline/jev.js');
  const { selection } = snapshotsOfRun(runId);
  const rules = recAll(selection.prefilter);
  const jev = { ...recAll(selection.jev), ...recAll(selection.thresholds) };
  const criteria = recAll(selection.criteria);

  const channels = new Map(db.listChannels(db.collectionOfRun(runId)).map((c) => [c.tgId, c]));
  // In the order in which they were read.
  const posts = db.listPosts(db.selectionOfRun(runId)).sort((a, b) => a.id - b.id);
  const read = [...new Set(posts.map((p) => p.channelTgId))];
  const prefilter = new Prefilter(rules);
  const requests: string[] = [];
  const depths = [...new Set(read.map((id) => channels.get(id)!.depth))];
  for (const depth of depths) {
    const inputs = read
      .filter((id) => channels.get(id)!.depth === depth)
      .flatMap((id) =>
        prefilter
          .apply(posts.filter((p) => p.channelTgId === id))
          .filter(({ verdict }) => verdict.keep)
          .map(({ post }) => ({ key: `${id}:${post.msgId}`, channel: channels.get(id)!.title, text: post.text })),
      );
    for (const batch of buildBatches(inputs, jev)) {
      const { state, questions } = buildRequest(batch, criteria, jev);
      requests.push(JSON.stringify({ model: jev.model, state, questions }));
    }
  }
  return requests;
}

const sent = () => vi.mocked(llm.decide).mock.calls.map(([request]) => JSON.stringify(request));

/** The walk's options, made again from the snapshots. */
function rebuildWalk(runId: string) {
  const { collection, selection } = snapshotsOfRun(runId);
  return {
    seeds: rec(collection.seeds),
    settings: {
      sinceUnix: rec(collection.window.sinceUnix),
      ...recAll(collection.walk),
      maxJoinsPerRun: rec(collection.joinCap),
      gate: recAll(collection.gate),
      prefilter: recAll(selection.prefilter),
    },
  };
}

describe('the snapshots of a new run', () => {
  it('rebuild the walk options and every Jev request exactly, whatever changes while the run is on and after', async () => {
    await configure();
    setWorld(defaultWorld);
    const p = project();
    const tg = vi.mocked(await import('../src/server/telegram.js'));
    const walk = vi.mocked((await import('../src/server/pipeline/walk.js')).walkBubble);
    walk.mockClear();
    vi.mocked(llm.decide).mockClear();
    // The project and the config change before the first channel is resolved.
    const resolve = tg.resolveChannel.getMockImplementation()!;
    let atFirstRequest: unknown;
    tg.resolveChannel.mockImplementationOnce(async (name) => {
      const runId = walk.mock.calls[0]![2].runId;
      atFirstRequest = snapshotsOfRun(runId);
      await changeEverything(p.id);
      return resolve(name);
    });

    const { runId } = await startRun(p.id);
    await waitForRun(db, runId);

    const [seeds, settings] = walk.mock.calls[0]!;
    const rebuilt = rebuildWalk(runId);
    expect(rebuilt.seeds).toEqual(seeds);
    expect(rebuilt.settings).toEqual(settings);
    expect(rebuilt.settings.maxJoinsPerRun).toBe(7);
    expect(sent().length).toBeGreaterThan(2);
    expect(await rebuildJevRequests(runId)).toEqual(sent());
    const { collection, selection } = snapshotsOfRun(runId);
    expect(rec(collection.walkTopic.topicStatement)).toBe(BRIEF.topicStatement);
    expect(collection.walkTopic).toEqual(selection.criteria);
    expect([collection.version, selection.version]).toEqual([2, 2]);
    expect(rec(selection.wording)).toBe(1);
    expect(rec(selection.dropKinds)).toEqual(['promotion', 'off_topic']);
    expect(rec(collection.window.hours)).toBe(720);
    // Written before the first request, and as it was then.
    expect(snapshotsOfRun(runId)).toEqual(atFirstRequest);
  });

  it('stay as they are when the project and the config change afterwards', async () => {
    await configure();
    setWorld(defaultWorld);
    const p = project();
    const { runId } = await startRun(p.id);
    await waitForRun(db, runId);
    const before = snapshotsOfRun(runId);

    await changeEverything(p.id);

    expect(snapshotsOfRun(runId)).toEqual(before);
  });

  it('keep the thresholds of the walk and those of the selection apart', async () => {
    await configure([['# selection:\n#   relevanceThreshold: 0.30', 'selection:\n  relevanceThreshold: 0.3']]);
    setWorld(defaultWorld);
    const { runId } = await startRun(project().id);
    await waitForRun(db, runId);
    const { collection, selection } = snapshotsOfRun(runId);
    expect(recAll(collection.walkThresholds)).toEqual({ relevanceThreshold: 0.55, minSignal: 0.35 });
    expect(recAll(selection.thresholds)).toEqual({ relevanceThreshold: 0.3, minSignal: 0.35 });
  });

  it('are there for a run that stops before it reads anything', async () => {
    await configure();
    const p = project('nobody', '999');
    const { runId } = await startRun(p.id, { lookbackHours: 24 });
    expect((await waitForRun(db, runId)).status).toBe('failed');
    const { collection, selection } = snapshotsOfRun(runId);
    expect(rec(collection.window.hours)).toBe(24);
    expect(rec(selection.jev.enabled)).toBe(true);
  });

  it('say that Jev was off', async () => {
    await configure([['enabled: true', 'enabled: false']]);
    setWorld(defaultWorld);
    const { runId } = await startRun(project().id);
    await waitForRun(db, runId);
    expect(rec(snapshotsOfRun(runId).selection.jev.enabled)).toBe(false);
  });

  it('hold no secret', async () => {
    await configure();
    const { getConfig } = await import('../src/server/config.js');
    expect(getConfig().llm.apiKey).toBe(SECRETS.OPENROUTER_API_KEY);
    const { runId } = await startRun(project().id);
    await waitForRun(db, runId);
    const stored = JSON.stringify(snapshotsOfRun(runId));
    for (const secret of [...Object.values(SECRETS), getConfig().storage.sessionPath, getConfig().storage.dbPath]) {
      expect(stored).not.toContain(secret);
    }
  });
});
