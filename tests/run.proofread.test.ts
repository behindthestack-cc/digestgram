import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultWorld, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';

/** The proofreading pass inside a run: after the writer, before rendering, never failing the run. */
describe('a run proofreads its digest', () => {
  let pipeline: Pipeline;
  let chatImpl: ReturnType<typeof getImpl>;
  const getImpl = () => vi.mocked(pipeline.llm.chat).getMockImplementation() as NonNullable<ReturnType<ReturnType<typeof vi.mocked<typeof pipeline.llm.chat>>['getMockImplementation']>>;

  beforeAll(async () => {
    pipeline = await loadPipeline();
    chatImpl = getImpl();
  });

  afterEach(() => {
    vi.mocked(pipeline.llm.chat).mockImplementation(chatImpl);
    vi.mocked(pipeline.llm.chat).mockClear();
  });

  async function configure(extra: [string, string][] = []) {
    const file = path.join(tmp, `config-proofread-${Math.random().toString(36).slice(2)}.yaml`);
    fs.writeFileSync(file, patchedConfig([['maxConcurrency: 4', 'maxConcurrency: 1'], ...extra]));
    process.env.CONFIG_PATH = file;
    const { loadConfig } = await import('../src/server/config.js');
    loadConfig();
    setWorld(defaultWorld);
  }

  async function runProject(language = 'en', reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high') {
    const { db, startRun } = pipeline;
    const project = db.createProject({
      name: 'Proofread',
      brief: { description: 'Central banks', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language, ...(reasoningEffort ? { reasoningEffort } : {}) },
    });
    const { runId } = await startRun(project.id);
    const run = await waitForRun(db, runId);
    return { run, events: db.listEvents(runId), digest: run.digestId ? db.getDigest(run.digestId) : null };
  }

  const proofreadCalls = () =>
    vi.mocked(pipeline.llm.chat).mock.calls.map(([o]) => o).filter((o) => o.system?.startsWith('You are a proofreader'));

  it('runs a proofread phase after the writer, with the filter model, the language sentence and the digest as JSON', async () => {
    await configure();
    const { run, events, digest } = await runProject('es', 'high');
    expect(run.status).toBe('done');
    const phases = events.filter((e) => e.type === 'phase').map((e) => e.data?.phase);
    expect(phases.slice(-2)).toEqual(['proofread', 'render']);
    expect(phases.indexOf('write')).toBeLessThan(phases.indexOf('proofread'));

    const calls = proofreadCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe('test/filter');
    expect(calls[0]!.reasoningEffort).toBe('low');
    const { LANGUAGES } = await import('../src/shared/languages.js');
    expect(calls[0]!.system).toContain(LANGUAGES.es.instructionSentence);
    expect(JSON.parse(calls[0]!.user).title).toBe('Central banks tighten and payments shift');
    // Besides the digest, nothing else reaches the model: not the brief, not the posts.
    expect(calls[0]!.user).not.toContain('Central bank policy');
    expect(digest?.title).toBe('Central banks tighten and payments shift');
  });

  // #130: a small model spent half of a digest's time on thought at medium, and low found the same.
  it.each([
    ['high', undefined, 'low'],
    ['medium', undefined, 'low'],
    ['low', undefined, 'low'],
    ['minimal', undefined, 'minimal'],
    [undefined, 'reasoningEffort: medium', 'low'],
    // Nothing is named where the app's own effort is already low, or none is sent at all.
    [undefined, 'reasoningEffort: low', undefined],
    [undefined, 'reasoningEffort: null', undefined],
  ] as const)('thinks no harder than low: the project asks for %s, config.yaml has %s', async (project, app, sent) => {
    await configure(app ? [['reasoningEffort: low', app]] : []);
    await runProject('en', project);
    expect(proofreadCalls()[0]!.reasoningEffort).toBe(sent);
    const writer = vi.mocked(pipeline.llm.chat).mock.calls.map(([o]) => o).find((o) => o.model === 'test/writer');
    expect(writer?.reasoningEffort).toBe(project);
  });

  it('charges the call to the chat side of the run cost and leaves the funnel alone', async () => {
    await configure();
    const { run } = await runProject();
    const withPass = run.stats;
    await configure([['proofread: true', 'proofread: false']]);
    const { run: without } = await runProject();
    expect(withPass.cost.chatCalls).toBe(without.stats.cost.chatCalls + 1);
    expect(withPass.cost.chatCostUsd).toBeCloseTo(without.stats.cost.chatCostUsd + 0.0005, 10);
    expect(withPass.cost.jevCostUsd).toBe(without.stats.cost.jevCostUsd);
    expect(withPass.funnel).toEqual(without.stats.funnel);
  });

  it('uses llm.proofreadModel when it is set', async () => {
    await configure([["proofreadModel: ''", 'proofreadModel: test/proofreader']]);
    await runProject();
    expect(proofreadCalls().map((o) => o.model)).toEqual(['test/proofreader']);
  });

  it('is shown as skipped and makes no call when llm.proofread is false', async () => {
    await configure([['proofread: true', 'proofread: false']]);
    const { run, events } = await runProject();
    expect(run.status).toBe('done');
    expect(proofreadCalls()).toHaveLength(0);
    expect(events.some((e) => e.type === 'phase' && e.data?.phase === 'proofread' && e.data?.skipped === true)).toBe(true);
  });

  it('keeps the original document, warns and succeeds when the call fails', async () => {
    await configure();
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
      if (opts.system?.startsWith('You are a proofreader')) throw new Error('proofreader unreachable');
      return chatImpl(opts);
    });
    const { run, events, digest } = await runProject();
    expect(run.status).toBe('done');
    expect(digest?.title).toBe('Central banks tighten and payments shift');
    const warning = events.find((e) => e.level === 'warn' && /proofread/i.test(e.message));
    expect(warning?.message).toContain('proofreader unreachable');
  });

  it('keeps the original document when the answer is not JSON', async () => {
    await configure();
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
      if (opts.system?.startsWith('You are a proofreader')) return { model: opts.model, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.0007 }, text: 'Sorry, I cannot.' };
      return chatImpl(opts);
    });
    const { run, events, digest } = await runProject();
    expect(run.status).toBe('done');
    expect(digest?.summary).toContain('Three decisions landed');
    expect(events.some((e) => e.level === 'warn' && /proofread/i.test(e.message))).toBe(true);
    // The unusable answer was paid for: its cost is on the chat side (writer + filter + the proofread call).
    await configure([['proofread: true', 'proofread: false']]);
    const { run: without } = await runProject();
    expect(run.stats.cost.chatCalls).toBe(without.stats.cost.chatCalls + 1);
    expect(run.stats.cost.chatCostUsd).toBeCloseTo(without.stats.cost.chatCostUsd + 0.0007, 10);
  });

  it('stores the proofread digest when the guard takes a fix', async () => {
    await configure();
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
      if (opts.system?.startsWith('You are a proofreader')) {
        const doc = JSON.parse(opts.user);
        doc.subtitle = 'A week of decisions.';
        return { model: opts.model, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, text: JSON.stringify(doc) };
      }
      return chatImpl(opts);
    });
    const { digest } = await runProject();
    expect(digest?.subtitle).toBe('A week of decisions.');
  });
});
