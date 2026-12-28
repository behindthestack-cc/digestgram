import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunEvent } from '../src/shared/types.js';
import type { MadeFrom } from '../src/shared/analyses.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';
import type { FastifyInstance } from 'fastify';
import { defaultWorld, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { Digest, RunSummary } from '../src/shared/types.js';
import { appOf } from './helpers/appOf.js';

/** Writing a digest from a selection, as a job (#89). */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
  app = appOf(registerProjects, registerRuns, registerNewSelection, registerAnalyses, registerDigests, registerSelections, registerCompare);
  setWorld(defaultWorld);
});

const call = async <T>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

const makeProject = (name: string) =>
  db.createProject({
    name,
    brief: {
      description: 'd',
      answers: [],
      keywords: [],
      topicStatement: `Money decisions of ${name}`,
      coverage: ['rates', 'fees'],
      sections: ['What happened', 'What is next'],
      sourceNote: 'Channels of analysts.',
      filterRules: ['Drop posts that only sell.'],
    },
    seeds: [defaultWorld.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });

/** "Run now", waited for; the writer requests it sent are in `writerRequests()`. */
async function runNow(projectId: string) {
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  expect(run.status, run.error ?? '').toBe('done');
  return run;
}

async function writeFrom(selectionId: string) {
  const res = await call<{ runId: string; error?: string }>('POST', `/api/selections/${selectionId}/digests`);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return waitForRun(db, res.body.runId);
}

/** What the writer model was asked, without the repair rounds. */
const writerRequests = () =>
  vi.mocked(llm.chat).mock.calls.map(([opts]) => opts).filter((o) => o.model === 'test/writer');
const filterRequests = () => vi.mocked(llm.chat).mock.calls.map(([opts]) => opts).filter((o) => o.model === 'test/filter' && !o.system?.startsWith('You are a proofreader'));

const digestOf = async (run: RunSummary) => (await call<{ digest: Digest }>('GET', `/api/digests/${run.digestId}`)).body.digest;

describe('a digest from a selection that a walk made', () => {
  it('asks the writer and the filter model exactly what the run asked them', async () => {
    const project = makeProject('Alpha money');
    vi.mocked(llm.chat).mockClear();
    const walk = await runNow(project.id);
    const [theirs] = writerRequests();
    const theirFilter = filterRequests();

    vi.mocked(llm.chat).mockClear();
    vi.mocked(llm.decide).mockClear();
    const job = await writeFrom(walk.selectionId!);

    expect(job.status, job.error ?? '').toBe('done');
    expect(job.kind).toBe('digest');
    expect(writerRequests()).toEqual([theirs]);
    expect(filterRequests()).toEqual(theirFilter);
    expect(llm.decide).not.toHaveBeenCalled();
  });
});

const recordedValue = <T>(value: T) => ({ origin: 'recorded' as const, recorded: value });

/** A selection of the same collection with the same verdicts and other criteria, as #88 will make them. */
function withCriteria(source: string, change: (snapshot: SelectionSnapshot) => SelectionSnapshot): string {
  const record = db.selectionRecord(source)!;
  const id = db.createSelection(record.collectionId, change(db.selectionSnapshot(source)!), 'Other criteria');
  db.insertSelectionPosts(id, db.selectionPostRows(source).map((row) => ({ ...row, verdict: row.jev })));
  db.finishSelection(id);
  return id;
}

const promptText = (requests: ReturnType<typeof writerRequests>) => requests.map((r) => `${r.system}\n${r.user}`).join('\n');

describe('a digest from a selection with other criteria', () => {
  it('gives the writer and the filter model its topic, coverage and rules, and nothing of the project\'s', async () => {
    const project = makeProject('Beta money');
    const walk = await runNow(project.id);
    const other = withCriteria(walk.selectionId!, (s) => ({
      ...s,
      criteria: {
        topicStatement: recordedValue('Card payment fees only'),
        coverage: recordedValue(['interchange']),
        filterRules: recordedValue(['Drop posts about rates.']),
      },
    }));

    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(other);

    expect(job.status, job.error ?? '').toBe('done');
    const [writer] = writerRequests();
    expect(writer!.user).toContain('What the reader wants: Card payment fees only');
    expect(writer!.user).toContain('1. interchange');
    expect(writer!.user).toContain('What happened | What is next');
    expect(writer!.user).toContain('Source note: Channels of analysts.');
    const everything = promptText([...writerRequests(), ...filterRequests()]);
    expect(everything).toContain('"filterRules":["Drop posts about rates."]');
    expect(everything).not.toContain('Money decisions of Beta money');
    expect(everything).not.toContain('1. rates');
    expect(everything).not.toContain('Drop posts that only sell.');
    expect((await digestOf(job)).meta.topicStatement).toBe('Card payment fees only');
  });

  it('is replayed by the scripts with what it asked, and with where each value came from', async () => {
    const { replayWriterInput } = await import('../src/server/pipeline/replay.js');
    const { userPrompt } = await import('../src/server/pipeline/writer.js');
    const project = makeProject('Tau money');
    const walk = await runNow(project.id);
    const other = withCriteria(walk.selectionId!, (s) => ({
      ...s,
      criteria: { ...s.criteria, topicStatement: recordedValue('Card payment fees only'), coverage: { origin: 'unknown' } },
    }));
    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(other);

    const { input, provenance } = await replayWriterInput(job.id);
    expect(userPrompt(input, new Map(input.posts.map((p, i) => [p.key, `q${i}`])))).toBe(writerRequests()[0]!.user);
    const sourceOf = (field: string) => provenance.find((p) => p.field === field)?.source;
    expect(sourceOf('topic')).toBe("the selection's criteria");
    expect(sourceOf('coverage')).toBe('current project');
  });

  it('takes the project\'s topic and coverage where the criteria are unknown, and says so', async () => {
    const project = makeProject('Gamma money');
    const walk = await runNow(project.id);
    const unknownCriteria = withCriteria(walk.selectionId!, (s) => ({
      ...s,
      criteria: { topicStatement: { origin: 'unknown' }, coverage: { origin: 'unknown' }, filterRules: s.criteria.filterRules },
    }));

    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(unknownCriteria);

    expect(writerRequests()[0]!.user).toContain('What the reader wants: Money decisions of Gamma money');
    const made = await madeFrom(job.digestId!);
    expect(made!.snapshot!.criteriaFromProject).toEqual(recordedValue(['topicStatement', 'coverage']));
  });
});

const madeFrom = async (digestId: string) =>
  (await call<{ madeFrom: MadeFrom | null }>('GET', `/api/digests/${digestId}/made-from`)).body.madeFrom;

const patch = async (id: string, body: object) => expect((await call('PATCH', `/api/projects/${id}`, body)).status).toBe(200);

describe('what shaped a digest', () => {
  it('is kept with each digest: two of one selection with other settings keep their own', async () => {
    const project = makeProject('Delta money');
    const walk = await runNow(project.id);
    const first = await writeFrom(walk.selectionId!);
    await patch(project.id, { brief: { ...project.brief, sections: ['Only this'], sourceNote: 'Another note.' }, settings: { ...project.settings, language: 'es' } });
    const second = await writeFrom(walk.selectionId!);

    const a = (await madeFrom(first.digestId!))!.snapshot!;
    const b = (await madeFrom(second.digestId!))!.snapshot!;
    expect(a.sections).toEqual(recordedValue(['What happened', 'What is next']));
    expect(a.language).toEqual(recordedValue('en'));
    expect(b.sections).toEqual(recordedValue(['Only this']));
    expect(b.sourceNote).toEqual(recordedValue('Another note.'));
    expect(b.language).toEqual(recordedValue('es'));
    expect((await madeFrom(first.digestId!))!.selection.id).toBe(walk.selectionId);
    const listed = (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${walk.selectionId}`)).body.selection;
    expect(listed.digests.map((d) => d.id).sort()).toEqual([walk.digestId, first.digestId, second.digestId].sort());
    expect(listed.runId).toBe(walk.id);
  });

  it('rebuilds the writer\'s request with the three snapshots and the stored posts, after project and config changed', async () => {
    const project = makeProject('Epsilon money');
    const walk = await runNow(project.id);
    const { effectiveEffort, writeGlobalSettings } = await import('../src/server/appSettings.js');
    const { getConfig } = await import('../src/server/config.js');
    const cfg = getConfig();
    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(walk.selectionId!);
    const [asked] = writerRequests();
    const effort = effectiveEffort(asked!.reasoningEffort);

    const before = structuredClone(cfg);
    await patch(project.id, {
      name: 'Renamed',
      brief: { ...project.brief, topicStatement: 'Something else', coverage: ['other'], sections: ['Else'], sourceNote: 'Else.' },
      settings: { ...project.settings, language: 'es', lookbackHours: 24 },
    });
    Object.assign(cfg.llm, { writerModel: 'other/writer', temperature: 1, writerMaxTokens: 7, writerMaxInputChars: 10 });
    Object.assign(cfg.digest, { writerPostChars: 5, maxItemsForWriter: 1, sections: ['nothing'] });
    writeGlobalSettings({ reasoningEffort: effort === 'high' ? 'low' : 'high' });
    try {
      const rebuilt = await rebuild(job);
      expect(rebuilt.user).toBe(asked!.user);
      expect(rebuilt.system).toBe(asked!.system);
      expect(rebuilt.options).toEqual({ model: asked!.model, temperature: asked!.temperature, maxTokens: asked!.maxTokens, reasoningEffort: effort });
    } finally {
      writeGlobalSettings({ reasoningEffort: null });
      Object.assign(cfg, before);
    }
  });

  it('keeps the section ids the writer is given when neither project nor config names a section', async () => {
    const { getConfig } = await import('../src/server/config.js');
    const project = makeProject('Nu money');
    await patch(project.id, { brief: { ...project.brief, sections: [] } });
    const walk = await runNow(project.id);
    const { digest } = getConfig();
    const { sections } = digest;
    digest.sections = [];
    try {
      vi.mocked(llm.chat).mockClear();
      const job = await writeFrom(walk.selectionId!);
      const { limits } = (await madeFrom(job.digestId!))!.snapshot!;
      expect(limits.sectionIds).toEqual(recordedValue(['what_happened', 'signals', 'notable_posts']));
      expect(writerRequests()[0]!.user).toContain('(use these ids): what_happened, signals, notable_posts');
    } finally {
      digest.sections = sections;
    }
  });

  it('says of Jev only what the selection knows', async () => {
    const project = makeProject('Xi money');
    const walk = await runNow(project.id);
    const jevOf = async (jev: Partial<SelectionSnapshot['jev']>) => {
      const id = withCriteria(walk.selectionId!, (s) => ({ ...s, jev: { ...s.jev, ...jev } }));
      return (await madeFrom((await writeFrom(id)).digestId!))!.snapshot!.models.jev;
    };
    const guess = (enabled: boolean) => ({ origin: 'reconstructed' as const, reconstructed: enabled, from: 'its verdicts' });
    expect(await jevOf({})).toEqual(recordedValue('typesafe/jev-1.14'));
    expect(await jevOf({ enabled: { origin: 'unknown' } })).toEqual({ origin: 'unknown' });
    expect(await jevOf({ enabled: guess(false) })).toEqual({ origin: 'reconstructed', reconstructed: null, from: 'its verdicts' });
    expect(await jevOf({ enabled: guess(true) })).toEqual({ origin: 'reconstructed', reconstructed: 'typesafe/jev-1.14', from: 'its verdicts' });
  });
});

/** The writer's request from the three snapshots and the stored posts, with nothing of the project or the config. */
async function rebuild(job: RunSummary) {
  const { selectWriterPosts } = await import('../src/server/pipeline/digestCorpus.js');
  const { buildWriterInput, resolveLanguage, systemPrompt, userPrompt } = await import('../src/server/pipeline/writer.js');
  const { formatUtc } = await import('../src/server/util.js');
  const value = <T>(v: { origin: string; recorded?: T; reconstructed?: T }) => (v.recorded ?? v.reconstructed) as T;

  const collection = db.collectionSnapshot(job.collectionId!)!;
  const analysis = db.analysisSnapshot(job.analysisId!)!;
  if (analysis.version !== 3 || analysis.kind !== 'digest') throw new Error('not the snapshot of a digest');
  const limits = analysis.limits;
  const selected = selectWriterPosts({
    posts: db.listPosts(job.selectionId!, { stage: 'jev', analysisId: job.analysisId! }),
    channels: db.listChannels(job.collectionId!),
    maxInputChars: value(limits.writerMaxInputChars),
  });
  const input = {
    ...buildWriterInput({
      project: { name: value(analysis.projectName), brief: { description: '', answers: [], keywords: [], topicStatement: '' } },
      fields: {
        topicStatement: value(analysis.topicStatement),
        coverage: value(analysis.coverage),
        sections: value(analysis.sections),
        filterRules: value(analysis.filterRules),
        sourceNote: value(analysis.sourceNote),
      },
      language: value(analysis.language),
      windowFrom: formatUtc(new Date(value(collection.window.sinceUnix) * 1000)),
      windowTo: formatUtc(new Date(value(analysis.window.untilUnix) * 1000)),
      channels: selected.channels,
      posts: selected.full,
      gists: selected.gists,
    }),
    sectionIds: value(limits.sectionIds),
  };
  const ids = new Map([...input.posts, ...(input.gists ?? [])].map((p, i) => [p.key, `q${i}`]));
  return {
    system: systemPrompt(resolveLanguage(input)),
    user: userPrompt(input, ids),
    options: { model: value<string>(analysis.models.writer), temperature: value<number>(limits.temperature), maxTokens: value<number>(limits.writerMaxTokens), reasoningEffort: value(analysis.reasoningEffort) },
  };
}

const events = async (runId: string) => db.listEvents(runId) as RunEvent[];

describe('the job', () => {
  it('has progress, events, cost and counts of its collection and selection', async () => {
    const project = makeProject('Zeta money');
    const walk = await runNow(project.id);
    const job = await writeFrom(walk.selectionId!);

    expect(job.stats.cost.jevCalls).toBe(0);
    expect(job.stats.cost.totalUsd).toBeGreaterThan(0);
    expect(job.stats.cost.totalUsd).toBeLessThan(walk.stats.cost.totalUsd);
    expect(job.stats.funnel).toEqual(walk.stats.funnel);
    const phases = (await events(job.id)).filter((e) => e.type === 'phase').map((e) => e.data?.phase);
    expect(phases).toEqual(['read', 'write', 'proofread', 'render']);
    const theirs = (await digestOf(walk)).meta;
    const ours = (await digestOf(job)).meta;
    expect(ours).toMatchObject({
      channelsCount: theirs.channelsCount,
      postsConsidered: theirs.postsConsidered,
      postsInDigest: theirs.postsInDigest,
      depth: theirs.depth,
      windowFrom: theirs.windowFrom,
      windowTo: theirs.windowTo,
      models: theirs.models,
      costUsd: job.stats.cost.totalUsd,
    });
  });

  it('ends the window where the reading of the collection ended, for "Run now" too', async () => {
    const project = makeProject('Eta money');
    const walk = await runNow(project.id);
    const stored = JSON.parse(
      String(db.getDb().prepare('SELECT read_ended FROM collections WHERE id = ?').get(walk.collectionId!)!.read_ended),
    ) as { origin: string; recorded: string };
    expect(stored.origin).toBe('recorded');
    const expected = `${stored.recorded.slice(0, 10)} ${stored.recorded.slice(11, 16)} UTC`;
    expect((await digestOf(walk)).meta.windowTo).toBe(expected);
    await new Promise((r) => setTimeout(r, 20));
    const job = await writeFrom(walk.selectionId!);
    expect((await madeFrom(job.digestId!))!.snapshot!.window.untilUnix).toEqual(recordedValue(Math.floor(Date.parse(stored.recorded) / 1000)));
    expect((await digestOf(job)).meta.windowTo).toBe(expected);
  });

  it('ends with the sentence about survivors for a selection that kept nothing', async () => {
    const project = makeProject('Theta money');
    const walk = await runNow(project.id);
    const none = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${walk.selectionId}/selections`, {
      relevanceThreshold: 1,
    });
    await waitForRun(db, none.body.runId);
    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(none.body.selectionId);
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/^No posts survived filtering/);
    expect(llm.chat).not.toHaveBeenCalled();
  });

  it('can be cancelled until the writer starts, and not after', async () => {
    const project = makeProject('Iota money');
    const walk = await runNow(project.id);
    const chat = vi.mocked(llm.chat).getMockImplementation()!;
    let runId = '';
    const answers: { status: number; body: { error?: string } }[] = [];
    try {
      vi.mocked(llm.chat).mockImplementation(async (opts) => {
        if (opts.model === 'test/filter' && !opts.system?.startsWith('You are a proofreader')) {
          await call('POST', `/api/runs/${runId}/cancel`);
        }
        return chat(opts);
      });
      vi.mocked(llm.chat).mockClear();
      const started = await call<{ runId: string }>('POST', `/api/selections/${walk.selectionId}/digests`);
      runId = started.body.runId;
      const cancelled = await waitForRun(db, runId);
      expect(cancelled.status).toBe('cancelled');
      expect(cancelled.stats.cost.chatCostUsd).toBeGreaterThan(0);
      expect(writerRequests()).toEqual([]);

      vi.mocked(llm.chat).mockImplementation(async (opts) => {
        if (opts.model === 'test/writer') answers.push((await call<{ error?: string }>('POST', `/api/runs/${runId}/cancel`)) as never);
        return chat(opts);
      });
      const again = await call<{ runId: string }>('POST', `/api/selections/${walk.selectionId}/digests`);
      runId = again.body.runId;
      expect((await waitForRun(db, runId)).status).toBe('done');
      expect(answers[0]).toMatchObject({ status: 400, body: { error: expect.stringContaining('writer has started') } });

      // "Run now" writes a digest too.
      answers.length = 0;
      runId = (await startRun(project.id)).runId;
      expect((await waitForRun(db, runId)).status).toBe('done');
      expect(answers[0]).toEqual({ status: 400, body: { error: "The writer has started, so this digest can't be cancelled any more." } });
    } finally {
      vi.mocked(llm.chat).mockImplementation(chat);
    }
  });

  it('is not there to cancel when this server is not doing it, and no request is left over', async () => {
    const project = makeProject('Tau money');
    const walk = await runNow(project.id);
    // Stored as running, as after a stopped server.
    const runId = db.createDigestRun({ projectId: project.id, collectionId: walk.collectionId!, selectionId: walk.selectionId!, stats: db.emptyStats() });
    expect(await call('POST', `/api/runs/${runId}/cancel`)).toEqual({
      status: 400,
      body: { error: "This server isn't working on this run, so there is nothing to cancel." },
    });
    // A request kept for later would cancel the run once a job does it.
    const { runJob } = await import('../src/server/runs.js');
    runJob(runId, async (ledger) => (ledger.cancelRequested() ? ledger.cancelled() : ledger.done('Done')));
    expect((await waitForRun(db, runId)).status).toBe('done');
  });

  it('can be cancelled before it began, and then asks no model', async () => {
    const project = makeProject('Omicron money');
    const walk = await runNow(project.id);
    const { cancelRun } = await import('../src/server/runs.js');
    const { startDigestJob } = await import('../src/server/analyses/job.js');
    vi.mocked(llm.chat).mockClear();
    const started = startDigestJob(walk.selectionId!);
    if (!started.ok) throw new Error(started.error);
    cancelRun(started.runId);
    const cancelled = await waitForRun(db, started.runId);
    expect(cancelled.status).toBe('cancelled');
    expect(llm.chat).not.toHaveBeenCalled();
    // It is seen once the posts are read, before the readers' work is planned.
    expect(cancelled.analysisId).toBeNull();
  });

  it('runs beside another of the same selection, each with its own digest, verdicts and cost', async () => {
    const project = makeProject('Pi money');
    const walk = await runNow(project.id);
    const [a, b] = await Promise.all([writeFrom(walk.selectionId!), writeFrom(walk.selectionId!)]);
    expect([a.status, b.status]).toEqual(['done', 'done']);
    expect(a.digestId).not.toBe(b.digestId);
    expect(a.analysisId).not.toBe(b.analysisId);
    expect(a.stats.cost).toEqual(b.stats.cost);
    const kept = (run: RunSummary) => db.listPosts(walk.selectionId!, { stage: 'llm', analysisId: run.analysisId! }).length;
    expect(kept(a)).toBeGreaterThan(0);
    expect(kept(a)).toBe(kept(b));
  });

  it('that was stopped with the server is marked as failed, and its selection stays as it was', async () => {
    const { failInterruptedRuns } = await import('../src/server/atStart.js');
    const { INTERRUPTED_MESSAGE } = await import('../src/server/runs.js');
    const project = makeProject('Rho money');
    const walk = await runNow(project.id);
    const runId = db.createDigestRun({ projectId: project.id, collectionId: walk.collectionId!, selectionId: walk.selectionId!, stats: db.emptyStats() });
    failInterruptedRuns();
    expect(db.getRun(runId)).toMatchObject({ status: 'failed', error: INTERRUPTED_MESSAGE });
    expect([db.selectionStatus(walk.selectionId!), db.collectionStatus(walk.collectionId!)]).toEqual(['finished', 'finished']);
    expect((await writeFrom(walk.selectionId!)).status).toBe('done');
  });

  it('ends the window with the last thing its walk did when that was stopped with the server', async () => {
    const project = makeProject('Sigma money');
    const walk = await runNow(project.id);
    // As a walk that a server was stopped under two days ago, and that the next start marked today.
    const { INTERRUPTED_MESSAGE } = await import('../src/server/runs.js');
    const d = db.getDb();
    const last = Date.now() - 48 * 3600_000;
    d.prepare('UPDATE collections SET read_ended = NULL WHERE id = ?').run(walk.collectionId!);
    d.prepare("UPDATE runs SET stats_json = json_set(stats_json, '$.finishedAt', NULL) WHERE id = ?").run(walk.id);
    d.prepare('UPDATE run_events SET ts = ? WHERE run_id = ?').run(last, walk.id);
    d.prepare("INSERT INTO run_events (run_id, ts, type, level, message) VALUES (?, ?, 'error', 'error', ?)").run(walk.id, Date.now(), INTERRUPTED_MESSAGE);

    const job = await writeFrom(walk.selectionId!);
    expect((await madeFrom(job.digestId!))!.snapshot!.window.untilUnix).toEqual({
      origin: 'reconstructed',
      reconstructed: Math.floor(last / 1000),
      from: 'the last event of the run that read the collection',
    });
  });

  it('refuses a selection that is not there or still being made', async () => {
    expect((await call('POST', '/api/selections/sel_no/digests')).status).toBe(404);
    const project = makeProject('Kappa money');
    const walk = await runNow(project.id);
    const unfinished = db.createSelection(walk.collectionId!);
    expect((await call('POST', `/api/selections/${unfinished}/digests`)).status).toBe(400);
  });
});

describe('the events of a run that is not there', () => {
  it('are a 404, not a stream that stays open', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/runs/run_no/events', payloadAsStream: true });
    // Ends the ping timer of a handler that opened a stream.
    (res.raw.res as unknown as { req: { emit(event: string): void } }).req.emit('close');
    expect(res.statusCode).toBe(404);
    let sent = '';
    for await (const chunk of res.stream()) sent += String(chunk);
    expect(JSON.parse(sent)).toEqual({ error: 'Run not found.' });
  });
});

describe('a digest of a collection from before reading ends were kept', () => {
  it('asks the writer what the run did, apart from the end of the window, which was worked out', async () => {
    const project = makeProject('Lambda money');
    vi.mocked(llm.chat).mockClear();
    const walk = await runNow(project.id);
    const [theirs] = writerRequests();
    // As the conversion of such a run left it, an hour earlier so that the difference is sure to show.
    const from = "the run's first event after its walk";
    const earlier = new Date(Date.now() - 3600_000).toISOString();
    db.getDb()
      .prepare('UPDATE collections SET read_ended = ? WHERE id = ?')
      .run(JSON.stringify({ origin: 'reconstructed', reconstructed: earlier, from }), walk.collectionId!);

    vi.mocked(llm.chat).mockClear();
    const job = await writeFrom(walk.selectionId!);

    const [ours] = writerRequests();
    const endless = (prompt: string) => prompt.replace(/^(Window: .* → ).*$/m, '$1(end of the window)');
    expect(ours!.user).not.toBe(theirs!.user);
    expect(endless(ours!.user)).toBe(endless(theirs!.user));
    expect({ ...ours, user: '' }).toEqual({ ...theirs, user: '' });
    expect((await madeFrom(job.digestId!))!.snapshot!.window.untilUnix).toMatchObject({ origin: 'reconstructed', from });
  });
});

describe('the run that made a selection', () => {
  it('stays that one on the pages of the selection and of a comparison, after digests were written from it', async () => {
    const project = makeProject('Mu money');
    const walk = await runNow(project.id);
    const other = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${walk.selectionId}/selections`, {
      relevanceThreshold: 0.2,
    });
    await waitForRun(db, other.body.runId);
    await writeFrom(other.body.selectionId);
    await writeFrom(walk.selectionId!);

    const { body } = await call<{ compare: { first: { runId: string }; second: { runId: string } } }>(
      'GET',
      `/api/compare/${walk.selectionId}/${other.body.selectionId}`,
    );
    expect([body.compare.first.runId, body.compare.second.runId]).toEqual([walk.id, other.body.runId]);
  });
});
