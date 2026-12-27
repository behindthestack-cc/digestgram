import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { PostRecord, RunSummary } from '../src/shared/types.js';
import type { SelectionSettings } from '../src/shared/selectionSettings.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import type { Comparison } from '../src/shared/compare.js';
import type { CollectionDetail, SelectionDetail } from '../src/shared/collections.js';
import { appOf } from './helpers/appOf.js';

/** A new selection with other thresholds or dropped kinds, and its free preview (#85). */

/** A seeded generator, so that a failing pair can be run again. */
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}
const next = random(7);
const WORDS = 'harbour ledger timber orchard rail budget signal tariff glacier archive vessel council quarry meadow lantern bridge cotton ferry pension copper'.split(' ');
const sentence = (n: number) => `Report ${n}: ${Array.from({ length: 14 }, () => WORDS[Math.floor(next() * WORDS.length)]).join(' ')}`;

/** Scores in steps of a twentieth, so that thresholds can equal stored ones. */
const score = () => Math.floor(next() * 21) / 20;
const KINDS = ['news', 'news', 'analysis', 'promotion', 'off_topic'];

let n = 0;
const post = () => ({
  text: `${sentence(++n)} [rel=${score()}] [sig=${(score() * 3).toFixed(3)}] [kind=${KINDS[Math.floor(next() * KINDS.length)]}]`,
  views: 1000,
});
const posts = (count: number) => Array.from({ length: count }, post);

const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta'), gamma: channel('3', 'gamma', 'Gamma') },
  similar: { alpha: [], beta: [], gamma: [] },
  posts: {
    alpha: [...posts(40), { text: 'ok', views: 10 }],
    beta: posts(30),
    // A channel whose posts are few, so that thresholds can take all of it away.
    gamma: posts(3),
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let tg: typeof import('../src/server/telegram.js');
let app: FastifyInstance;
let projectId: string;
let walkRun: string;
let source: string;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  tg = await import('../src/server/telegram.js');
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
  app = appOf(registerProjects, registerRuns, registerNewSelection, registerCollections, registerSelections, registerCompare);

  const fake = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts) => {
    const res = await fake(opts);
    const texts = new Map((opts.state as { posts: { id: string; text: string }[] }).posts.map((p) => [p.id, p.text]));
    for (const [key, answer] of Object.entries(res.answers as Record<string, { choice?: string }>)) {
      const kind = key.startsWith('kind_') ? texts.get(key.slice(5))?.match(/\[kind=(\w+)\]/) : null;
      if (kind) answer.choice = kind[1];
    }
    return res;
  });

  setWorld(world);
  const project = db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
    seeds: Object.values(world.channels).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  projectId = project.id;
  walkRun = (await startRun(project.id)).runId;
  await waitForRun(db, walkRun);
  source = db.selectionOfRun(walkRun);
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};
const preview = async (body: object = {}, from = source) =>
  (await call<{ preview: SelectionPreview }>('POST', `/api/selections/${from}/preview`, body)).body.preview;

async function make(body: object = {}, from = source) {
  const res = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${from}/selections`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  return { ...res.body, run };
}

const verdicts = (list: PostRecord[]) =>
  list.map((p) => [p.channelTgId, p.msgId, p.prefilter, p.prefilterReason, p.jev]);
const kept = (list: PostRecord[]) => list.filter((p) => p.prefilter === 'keep' && p.jev?.keep);
const key = (p: PostRecord) => `${p.channelTgId}:${p.msgId}`;

/** Everything stored of a selection and its collection, to see that nothing of it changed. */
function rowsOf(selectionId: string) {
  const d = db.getDb();
  const all = (sql: string) => d.prepare(sql).all(selectionId);
  return {
    selection: all('SELECT * FROM selections WHERE id = ?'),
    verdicts: all('SELECT * FROM selection_posts WHERE selection_id = ? ORDER BY post_id'),
    collection: all('SELECT c.* FROM collections c JOIN selections s ON s.collection_id = c.id WHERE s.id = ?'),
    posts: all('SELECT p.* FROM collection_posts p JOIN selections s ON s.collection_id = p.collection_id WHERE s.id = ? ORDER BY p.id'),
    channels: all('SELECT h.* FROM collection_channels h JOIN selections s ON s.collection_id = h.collection_id WHERE s.id = ? ORDER BY h.tg_id'),
  };
}

describe('a new selection with unchanged values', () => {
  it('has the same posts, verdicts and reasons, costs nothing and needs no Telegram', async () => {
    const before = rowsOf(source);
    const collections = db.getDb().prepare('SELECT count(*) AS n FROM collections').get()!.n;
    vi.mocked(llm.decide).mockClear();
    vi.mocked(llm.chat).mockClear();
    vi.mocked(tg.fetchPosts).mockClear();
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: false, authorized: false, user: null, pendingAuth: false } as never);

    const { selectionId, run } = await make();

    expect(run.status).toBe('done');
    expect(run.kind).toBe('selection');
    expect(run.stats.cost.totalUsd).toBe(0);
    expect(verdicts(db.listPosts(selectionId))).toEqual(verdicts(db.listPosts(source)));
    expect(db.selectionStatus(selectionId)).toBe('finished');
    expect(vi.mocked(llm.decide)).not.toHaveBeenCalled();
    expect(vi.mocked(llm.chat)).not.toHaveBeenCalled();
    expect(vi.mocked(tg.fetchPosts)).not.toHaveBeenCalled();
    expect(db.getDb().prepare('SELECT count(*) AS n FROM collections').get()!.n).toBe(collections);
    expect(rowsOf(source)).toEqual(before);
    expect(db.selectionSnapshot(selectionId)).toEqual({
      ...db.selectionSnapshot(source),
      startedFrom: { origin: 'recorded', recorded: source },
    });
    expect(db.listEvents(run.id).at(-1)!.message).toBe(
      `Selection ready: ${kept(db.listPosts(source)).length} of ${db.listPosts(source).length} posts kept`,
    );
  });
});

type Thresholds = Pick<SelectionSettings, 'relevanceThreshold' | 'minSignal' | 'dropKinds'>;

/** Fifty pairs of thresholds and kinds, among them stored scores, 0 and 1. */
function pairs(): Thresholds[] {
  const stored = db.listPosts(source).filter((p) => p.prefilter === 'keep');
  const pick = (values: number[]) => values[Math.floor(next() * values.length)]!;
  const relevances = stored.map((p) => p.jev!.relevance);
  const signals = stored.map((p) => p.jev!.signal);
  const edges: Thresholds[] = [
    { relevanceThreshold: 0, minSignal: 0, dropKinds: [] },
    { relevanceThreshold: 1, minSignal: 1, dropKinds: ['promotion', 'off_topic'] },
    { relevanceThreshold: relevances[0]!, minSignal: signals[0]!, dropKinds: ['promotion'] },
    { relevanceThreshold: 0.55, minSignal: 0.35, dropKinds: ['off_topic'] },
    { relevanceThreshold: 1, minSignal: 0, dropKinds: [] },
  ];
  const kinds: Thresholds['dropKinds'][] = [[], ['promotion'], ['off_topic'], ['promotion', 'off_topic']];
  const drawn = Array.from({ length: 50 }, (_, i) => ({
    relevanceThreshold: i % 2 ? pick(relevances) : next(),
    minSignal: i % 3 ? pick(signals) : next(),
    dropKinds: kinds[i % 4]!,
  }));
  return [...edges, ...drawn];
}

describe('the preview and the finished selection', () => {
  it('agree for at least 50 pairs of thresholds', async () => {
    const before = rowsOf(source);
    const original = new Set(kept(db.listPosts(source)).map(key));
    vi.mocked(llm.decide).mockClear();

    for (const settings of pairs()) {
      const forecast = await preview(settings);
      const { selectionId } = await make(settings);
      const survivors = kept(db.listPosts(selectionId));
      const keys = new Set(survivors.map(key));
      const label = JSON.stringify(settings);
      expect(forecast.posts.kept, label).toBe(survivors.length);
      expect(forecast.channels.kept, label).toBe(new Set(survivors.map((p) => p.channelTgId)).size);
      expect(forecast.added, label).toBe([...keys].filter((k) => !original.has(k)).length);
      expect(forecast.removed, label).toBe([...original].filter((k) => !keys.has(k)).length);
    }
    expect(vi.mocked(llm.decide)).not.toHaveBeenCalled();
    expect(rowsOf(source)).toEqual(before);
  }, 120_000);
});

describe('the preview', () => {
  it('writes nothing and starts from the values of the selection', async () => {
    const count = () => db.getDb().prepare('SELECT (SELECT count(*) FROM runs) + (SELECT count(*) FROM selections) AS n').get()!.n;
    const before = count();
    const result = await preview();

    expect(count()).toBe(before);
    expect(result.settings).toMatchObject({ relevanceThreshold: 0.55, minSignal: 0.35, dropKinds: ['promotion', 'off_topic'] });
    expect(result.origins).toMatchObject({ relevanceThreshold: 'recorded', minSignal: 'recorded', dropKinds: 'recorded' });
    expect(result.posts).toMatchObject({ total: 74, withoutAnswer: 0 });
    expect(result.posts.kept).toBe(result.before.posts);
    expect(result.channels.perChannel.reduce((sum, c) => sum + c.kept, 0)).toBe(result.posts.kept);
  });

  it('shows the posts just above and just below the line that the moved value decides', async () => {
    const all = db.listPosts(source).filter((p) => p.prefilter === 'keep');
    const passes = (p: PostRecord) => p.jev!.signal >= 0.35 && !['promotion', 'off_topic'].includes(p.jev!.kind ?? '');
    const sorted = all.filter(passes).map((p) => p.jev!.relevance).sort((a, b) => a - b);

    const result = await preview({ relevanceThreshold: 0.6, moved: 'relevanceThreshold' });

    expect(result.examples.above.map((e) => e.relevance)).toEqual(sorted.filter((r) => r >= 0.6).slice(0, 5));
    expect(result.examples.below.map((e) => e.relevance)).toEqual(sorted.filter((r) => r < 0.6).reverse().slice(0, 5));
    expect(result.examples.above[0]).toMatchObject({ channel: expect.any(String), text: expect.any(String), url: expect.any(String) });

    const signal = await preview({ minSignal: 0.5, moved: 'minSignal' });
    expect(signal.examples.below.every((e) => e.signal < 0.5 && e.relevance >= 0.55)).toBe(true);
    expect(signal.examples.above.every((e) => e.signal >= 0.5)).toBe(true);
    expect(signal.examples.below.length).toBeGreaterThan(0);

    const switched = await preview({ dropKinds: ['off_topic'], moved: 'promotion' });
    expect(switched.examples.above.map((e) => e.kind)).toEqual(switched.examples.above.map(() => 'promotion'));
    expect(switched.examples.above.length).toBeGreaterThan(0);
    expect(switched.examples.below).toEqual([]);
  });

  it('refuses values it does not know, and a selection that is none', async () => {
    expect((await call('POST', `/api/selections/${source}/preview`, { relevanceThreshold: 2 })).status).toBe(400);
    expect((await call('POST', `/api/selections/${source}/selections`, { relevance: 0.4 })).status).toBe(400);
    expect((await call('POST', '/api/selections/sel_none/preview', {})).status).toBe(404);
    expect((await call('POST', '/api/selections/sel_none/selections', {})).status).toBe(404);
  });
});

describe('the name and the snapshot of a new selection', () => {
  const nameOf = (id: string) => db.getDb().prepare('SELECT name FROM selections WHERE id = ?').get(id)!.name;

  it('is made from what was changed, or is the one given', async () => {
    const made = await make({ relevanceThreshold: 0.4 });
    expect(nameOf(made.selectionId)).toBe('Relevance from 0.40');
    const detail = (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${made.selectionId}`)).body.selection;
    expect(detail.changed?.map((f) => f.key)).toEqual(['thresholds.relevanceThreshold']);
    expect(db.selectionSnapshot(made.selectionId)!.thresholds).toEqual({
      relevanceThreshold: { origin: 'recorded', recorded: 0.4 },
      minSignal: { origin: 'recorded', recorded: 0.35 },
    });
    const given = await make({ relevanceThreshold: 0.4, name: '  Wide  ' });
    expect(nameOf(given.selectionId)).toBe('Wide');
    expect(nameOf(source)).toBeNull();
  });
});

describe('the pages’ answers', () => {
  it('list the new selections with their names under the collection, whose run stays the walk', async () => {
    const collectionId = db.collectionOfRun(walkRun);
    const { collection } = (await call<{ collection: CollectionDetail }>('GET', `/api/collections/${collectionId}`)).body;
    expect(collection.runId).toBe(walkRun);
    expect(collection.selections.find((s) => s.id === source)!.name).toBeNull();
    expect(collection.selections.map((s) => s.name)).toContain('Wide');
    const own = collection.selections.find((s) => s.name === 'Wide')!;
    const { selection } = (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${own.id}`)).body;
    expect(selection).toMatchObject({ name: 'Wide', costUsd: 0 });
    const { compare } = (await call<{ compare: Comparison }>('GET', `/api/compare/${source}/${own.id}`)).body;
    expect([compare.first.name, compare.second.name]).toEqual([null, 'Wide']);
    expect(compare.fields.filter((f) => f.status === 'different').map((f) => f.key)).toEqual(['thresholds.relevanceThreshold']);
  });
});

describe('a job and the runs', () => {
  it('is a run of its own kind, and not one of the project’s walks', async () => {
    const list = (await call<{ runs: RunSummary[] }>('GET', `/api/runs?projectId=${projectId}`)).body.runs;
    expect(list.filter((r) => r.kind === 'walk').map((r) => r.id)).toEqual([walkRun]);
    expect(list.filter((r) => r.kind === 'selection').length).toBeGreaterThan(50);
    const projects = (await call<{ projects: { id: string; runCount: number }[] }>('GET', '/api/projects')).body.projects;
    expect(projects.find((p) => p.id === projectId)!.runCount).toBe(1);
  });

  it('runs beside another job and beside a walk, each with its own result', async () => {
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: true, authorized: true, user: null, pendingAuth: false } as never);
    const [walk, wide, narrow] = await Promise.all([startRun(projectId), make({ relevanceThreshold: 0 }), make({ relevanceThreshold: 1 })]);
    expect((await waitForRun(db, walk.runId)).status).toBe('done');
    expect(verdicts(db.listPosts(db.selectionOfRun(walk.runId)))).toEqual(verdicts(db.listPosts(source)));
    expect(kept(db.listPosts(wide.selectionId)).length).toBe((await preview({ relevanceThreshold: 0 })).posts.kept);
    expect(kept(db.listPosts(narrow.selectionId)).length).toBe((await preview({ relevanceThreshold: 1 })).posts.kept);
    expect(db.listWalks().map((r) => r.id)).toEqual([walk.runId, walkRun]);
  });

  it('can be cancelled, and its selection is then incomplete', async () => {
    const { startSelectionJob } = await import('../src/server/selections/job.js');
    const { cancelRun } = await import('../src/server/runs.js');
    const { readSource } = await import('../src/server/selections/source.js');
    const settings = { ...readSource(source)!.start.settings, relevanceThreshold: 0.2, dropKinds: [] };
    const job = startSelectionJob(source, settings);
    if (!job.ok) throw new Error(job.error);
    cancelRun(job.runId);
    expect((await waitForRun(db, job.runId)).status).toBe('cancelled');
    expect(db.selectionStatus(job.selectionId)).toBe('incomplete');
  });

  it('is marked as failed at the next start when the server stopped under it', async () => {
    const { failInterruptedRuns } = await import('../src/server/atStart.js');
    const { runId, selectionId } = db.createSelectionRun({
      projectId,
      collectionId: db.collectionOfRun(walkRun),
      stats: db.emptyStats(),
      snapshot: db.selectionSnapshot(source)!,
      name: 'x',
      fromSelectionId: source,
    });
    failInterruptedRuns();
    expect(db.getRun(runId)).toMatchObject({ kind: 'selection', status: 'failed', error: 'The server stopped during this run.' });
    expect(db.selectionStatus(selectionId)).toBe('incomplete');
    expect(db.collectionStatus(db.collectionOfRun(walkRun))).toBe('finished');
  });

  it('refuses to start from a selection that is still being made', async () => {
    const { selectionId } = db.createSelectionRun({
      projectId,
      collectionId: db.collectionOfRun(walkRun),
      stats: db.emptyStats(),
      name: 'x',
      fromSelectionId: source,
    });
    expect((await call('POST', `/api/selections/${selectionId}/selections`, {})).status).toBe(400);
    const { failInterruptedRuns } = await import('../src/server/atStart.js');
    failInterruptedRuns();
  });
});

describe('a collection whose walk was cancelled', () => {
  it('can be selected from, and the preview says it is incomplete', async () => {
    const { cancelRun } = await import('../src/server/runs.js');
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: true, authorized: true, user: null, pendingAuth: false } as never);
    const { runId } = await startRun(projectId);
    cancelRun(runId);
    await waitForRun(db, runId);
    const from = db.selectionOfRun(runId);
    expect(db.collectionStatus(db.collectionOfRun(runId))).toBe('incomplete');
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: false, authorized: false, user: null, pendingAuth: false } as never);

    expect((await preview({}, from)).collectionStatus).toBe('incomplete');
    const made = await make({ relevanceThreshold: 0.2 }, from);
    expect(made.run.status).toBe('done');
    expect(db.collectionStatus(db.collectionOfRun(made.run.id))).toBe('incomplete');
  });
});

describe('a collection whose posts were not asked for their kind', () => {
  it('says that the switches for the kinds decide nothing', async () => {
    expect((await preview()).kindsAsked).toBe(true);
    const { getConfig } = await import('../src/server/config.js');
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: true, authorized: true, user: null, pendingAuth: false } as never);
    getConfig().jev.askKind = false;
    const { runId } = await startRun(projectId);
    await waitForRun(db, runId);
    getConfig().jev.askKind = true;
    expect((await preview({}, db.selectionOfRun(runId))).kindsAsked).toBe(false);
  });
});

describe('a selection with posts that Jev never answered about', () => {
  it('leaves them without an answer under every threshold, in the preview as in the selection', async () => {
    const { runId, selectionId } = db.createSelectionRun({
      projectId, collectionId: db.collectionOfRun(walkRun), stats: db.emptyStats(), snapshot: db.selectionSnapshot(source)!, name: 'Gaps', fromSelectionId: source,
    });
    const reasons = ['jev_error', 'jev_refusal'];
    const rows = db.selectionPostRows(source);
    // The first posts failed or were refused, the next ones had no answer, and the last were never judged.
    db.insertSelectionPosts(selectionId, rows.slice(0, -4).map((r, i) => ({
      ...r, prefilter: 'keep', prefilterReason: null,
      verdict: i < 6 ? { relevance: 0, signal: 0, kind: null, keep: false, reason: reasons[i % 2]! } : i < 9 ? null : r.jev,
    })));
    db.updateRun(runId, { status: 'failed', phase: 'failed' });

    const all = { relevanceThreshold: 0, minSignal: 0, dropKinds: [] };
    const forecast = await preview(all, selectionId);
    const made = await make(all, selectionId);

    const { selection } = (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${made.selectionId}`)).body;
    expect(forecast.posts).toEqual({ total: rows.length, kept: selection.stages.kept, withoutAnswer: selection.stages.withoutAnswer, droppedByPrefilter: selection.stages.droppedByPrefilter });
    expect(selection.stages.withoutAnswer).toBeGreaterThanOrEqual(13);
    expect(selection.status).toBe('incomplete');
  });
});

describe('a collection for which Jev was switched off', () => {
  it('says so, shows no posts near the line and keeps every post whatever the thresholds', async () => {
    const { getConfig } = await import('../src/server/config.js');
    vi.mocked(tg.status).mockResolvedValue({ hasCredentials: true, authorized: true, user: null, pendingAuth: false } as never);
    getConfig().jev.enabled = false;
    const { runId } = await startRun(projectId);
    await waitForRun(db, runId);
    getConfig().jev.enabled = true;
    const from = db.selectionOfRun(runId);

    const result = await preview({ relevanceThreshold: 1, minSignal: 1 }, from);

    expect(result.jevOff).toBe(true);
    expect(result.examples).toEqual({ above: [], below: [] });
    expect(result.posts.kept).toBe(result.before.posts);
    const made = await make({ relevanceThreshold: 1 }, from);
    expect(verdicts(db.listPosts(made.selectionId))).toEqual(verdicts(db.listPosts(from)));
    // A threshold that judged nothing isn't one the selection was made with.
    expect(result.madeName).toBe('Same settings as before');
    expect(db.selectionSnapshot(made.selectionId)!.thresholds).toEqual(db.selectionSnapshot(from)!.thresholds);
    expect(db.getDb().prepare('SELECT name FROM selections WHERE id = ?').get(made.selectionId)!.name).toBe('Same settings as before');
  });
});
