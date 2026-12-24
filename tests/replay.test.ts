import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// Freeze Date before the fixture is imported, as the golden test does: the window the run
// stores in its digest meta has to match the committed golden.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import { channel, patchedConfig, setWorld, tmp, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';

/**
 * Replay: replayWriterInput rebuilds a stored run's writer input. Runs are stored by the
 * bubble fixture; the committed digest-corpus goldens are read, never written.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden', 'digest-corpus');
const PIN_JEV: [string, string] = ['maxConcurrency: 4', 'maxConcurrency: 1'];

// Same sentences, marks and views as the corpus world of the golden test (eight posts).
const SENTENCES = [
  'Grain exporters now face a revised tariff schedule starting in March, officials said on Tuesday.',
  'Capital buffers for mid-sized lenders will rise by half a point, according to the new draft rules.',
  'A famous mayor spent the weekend repainting a lighthouse and posting about the colour choices.',
  'The coach of the local team shared a long story about his grandmother and her garden tomatoes.',
  'Singer Lila posted twelve photos of her new couch, and fans argued over the cushions all night.',
  'Our chef tested seven soup recipes today; the pumpkin one with chilli was surprisingly good.',
  'Treasury auctioned ten-year bonds at a yield slightly above analyst forecasts this morning.',
  'The central bank board voted to change reserve requirements for commercial lenders next quarter.',
];
const MARKS = [
  '[rel=0.9] [sig=2.4]',
  '[rel=0.6] [sig=1.5]',
  '[rel=0.56] [sig=3.0]',
  '[rel=0.99] [sig=1.95]',
  '[rel=0.987] [sig=1.95]',
  '[rel=0.7] [sig=1.2]',
  '[rel=0.85] [sig=2.2]',
  '[rel=0.95] [sig=1.4]',
];
const VIEWS = [3000, 9000, 4000, 8000, 5000, 7000, 6000, 2000];

function corpusWorld(texts = SENTENCES.map((s, i) => `${s} ${MARKS[i]}`)): World {
  return {
    channels: { corpus: channel('60', 'corpus', 'Corpus') },
    similar: {},
    posts: { corpus: texts.map((text, i) => ({ text, views: VIEWS[i] as number })) },
  };
}

const ID_KEYS = new Set(['id', 'runId', 'projectId', 'digestId', 'postId']);
function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, v !== null && v !== undefined && ID_KEYS.has(k) ? '<id>' : normalise(v)]),
    );
  }
  return value;
}

describe('replayWriterInput', () => {
  let pipeline: Pipeline;
  let chatMock: ReturnType<typeof vi.mocked<Pipeline['llm']['chat']>>;
  let replayWriterInput: typeof import('../src/server/pipeline/replay.js').replayWriterInput;
  let writeDigest: typeof import('../src/server/pipeline/writer.js').writeDigest;
  const original = { chat: undefined as Pipeline['llm']['chat'] | undefined };

  beforeAll(async () => {
    pipeline = await (await import('./fixtures/bubble.js')).loadPipeline();
    chatMock = vi.mocked(pipeline.llm.chat);
    original.chat = chatMock.getMockImplementation();
    ({ replayWriterInput } = await import('../src/server/pipeline/replay.js'));
    ({ writeDigest } = await import('../src/server/pipeline/writer.js'));
  });

  /** Store a run of the corpus world under the given config edits. */
  async function storeRun(name: string, config: [string, string][], world = corpusWorld()) {
    const { db, startRun } = pipeline;
    const file = path.join(tmp, `config-replay-${name}.yaml`);
    fs.writeFileSync(file, patchedConfig([PIN_JEV, ...config]));
    process.env.CONFIG_PATH = file;
    const { loadConfig } = await import('../src/server/config.js');
    loadConfig();
    setWorld(world);
    const c = world.channels.corpus as ReturnType<typeof channel>;
    const project = db.createProject({
      name: `Corpus ${name}`,
      brief: {
        description: 'Channels about central banks and payments',
        answers: [],
        keywords: ['central bank'],
        topicStatement: 'Central bank policy and payment regulation',
        exclusions: ['memes'],
      },
      seeds: [{ tgId: c.tgId, username: c.username, title: c.title, participants: c.participants }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });
    const { runId } = await startRun(project.id);
    const run = await waitForRun(db, runId);
    return { runId, run, project };
  }

  /** The writer call the replayed input sends, in the golden's shape. */
  async function writerCallOf(input: Parameters<typeof writeDigest>[0]) {
    chatMock.mockClear();
    await writeDigest(input);
    const [opts] = chatMock.mock.calls[0] as [Record<string, any>];
    const { model, system, user, ...options } = opts;
    return JSON.parse(
      JSON.stringify(normalise({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], options })),
    );
  }

  function goldenWriterCall(name: string) {
    const golden = JSON.parse(fs.readFileSync(path.join(GOLDEN_DIR, `${name}.json`), 'utf8'));
    return golden.chatCalls.filter((c: { model: string }) => c.model === 'test/writer')[0];
  }

  const equalsGolden: [string, [string, string][]][] = [
    ['budget-tripped', [['writerMaxInputChars: 60000', 'writerMaxInputChars: 573']]],
    ['stage-never', [['filterStage: always', 'filterStage: never']]],
    ['auto-skip', [['filterStage: always', 'filterStage: auto'], ['autoSkipFilterMaxChars: 12000', 'autoSkipFilterMaxChars: 100000']]],
  ];
  for (const [name, config] of equalsGolden) {
    it(`replays the writer call of the ${name} run`, { timeout: 30_000 }, async () => {
      const { runId } = await storeRun(name, config);
      const { input } = await replayWriterInput(runId);
      expect(await writerCallOf(input)).toEqual(goldenWriterCall(name));
    });
  }

  it('replays the window the run recorded, whatever the project says now, and falls back to the project for an old run', { timeout: 30_000 }, async () => {
    const { db } = pipeline;
    chatMock.mockImplementation(async (opts) => {
      if (opts.model === 'test/writer') throw new Error('writer down');
      return original.chat!(opts);
    });
    let stored;
    try {
      stored = await storeRun('window-recorded', []);
    } finally {
      chatMock.mockImplementation(original.chat!);
    }
    const { patchProject } = await import('../src/server/projects.js');
    const patched = patchProject(stored.project.id, { settings: { ...stored.project.settings, lookbackHours: 24 } });
    expect(patched.ok).toBe(true);

    // The run recorded its own 720-hour window: the project's new 24 hours does not count.
    const recorded = await replayWriterInput(stored.runId);
    expect(recorded.input.windowFrom).toBe('2025-02-12 12:00 UTC');
    expect(recorded.provenance).toContainEqual({ field: 'windowFrom', value: '2025-02-12 12:00 UTC', source: 'run stats lookbackHours' });

    // An old run has no recorded window: the project's lookback is used, as before.
    const { lookbackHours: _dropped, ...oldStats } = db.getRun(stored.runId)!.stats;
    db.updateRun(stored.runId, { stats: oldStats });
    const old = await replayWriterInput(stored.runId);
    expect(old.input.windowFrom).toBe('2025-03-13 12:00 UTC');
    expect(old.provenance).toContainEqual({ field: 'windowFrom', value: '2025-03-13 12:00 UTC', source: 'run stats and current project lookbackHours' });
  });

  it('reports the reconstructed window and its source for a run with no digest', { timeout: 30_000 }, async () => {
    const { db } = pipeline;
    chatMock.mockImplementation(async (opts) => {
      if (opts.model === 'test/writer') throw new Error('writer down');
      return original.chat!(opts);
    });
    let stored;
    try {
      stored = await storeRun('no-digest', []);
    } finally {
      chatMock.mockImplementation(original.chat!);
    }
    expect(stored.run.digestId).toBeNull();
    const { input, provenance } = await replayWriterInput(stored.runId);
    // The run started at the frozen 2025-03-14 12:00 UTC; the lookback is 720 hours.
    expect(input.windowFrom).toBe('2025-02-12 12:00 UTC');
    expect(input.windowTo).toBe('2025-03-14 12:00 UTC');
    expect(input.projectName).toBe('Corpus no-digest');
    expect(input.language).toBe('en');
    expect(provenance).toContainEqual({ field: 'windowFrom', value: '2025-02-12 12:00 UTC', source: 'run stats lookbackHours' });
    expect(provenance).toContainEqual({ field: 'windowTo', value: '2025-03-14 12:00 UTC', source: 'run stats' });
    expect(provenance.find((p) => p.field === 'topic')?.source).toBe('current project');
    expect(provenance.find((p) => p.field === 'reasoningEffort')?.source).toBe('Settings override or config.yaml');
    void db;
  });

  it('takes the window from the digest meta when the run has one', { timeout: 30_000 }, async () => {
    const { runId, run } = await storeRun('with-digest', []);
    const meta = pipeline.db.getDigest(run.digestId as string)!.meta;
    const { input, provenance } = await replayWriterInput(runId);
    expect(input.windowFrom).toBe(meta.windowFrom);
    expect(input.windowTo).toBe(meta.windowTo);
    expect(provenance.find((p) => p.field === 'windowFrom')?.source).toBe('digest meta');
  });

  it('sends the given effort even when Settings stores an override', { timeout: 30_000 }, async () => {
    const { runId } = await storeRun('effort', []);
    const { writeGlobalSettings } = await import('../src/server/appSettings.js');
    writeGlobalSettings({ reasoningEffort: 'low' });
    try {
      const { input, provenance } = await replayWriterInput(runId, { effort: 'high' });
      expect(provenance.find((p) => p.field === 'reasoningEffort')?.source).toBe('caller');
      const call = await writerCallOf(input);
      expect(call.options.reasoningEffort).toBe('high');
    } finally {
      writeGlobalSettings({ reasoningEffort: null });
    }
  });

  it('names the effective effort and its source when neither caller nor project sets one', { timeout: 30_000 }, async () => {
    const { runId } = await storeRun('effort-global', []);
    const { writeGlobalSettings } = await import('../src/server/appSettings.js');
    writeGlobalSettings({ reasoningEffort: 'medium' });
    try {
      const { provenance } = await replayWriterInput(runId);
      const effort = provenance.find((p) => p.field === 'reasoningEffort');
      expect(effort).toEqual({ field: 'reasoningEffort', value: 'medium', source: 'Settings override or config.yaml' });
    } finally {
      writeGlobalSettings({ reasoningEffort: null });
    }
  });

  it('replays every stored filter verdict, including the ones that drop a post', { timeout: 30_000 }, async () => {
    const { runId } = await storeRun('verdicts', []);
    const { replayFilterPort } = await import('../src/server/pipeline/replay.js');
    const survivors = pipeline.db.listPosts(pipeline.db.selectionOfRun(runId), { stage: 'jev', limit: 5000 });
    const inputs = survivors.map((p) => ({ key: `${p.channelTgId}:${p.msgId}`, channel: 'c', text: p.text, views: p.views, signal: 0, relevance: 0 }));
    const { verdicts, calls } = await replayFilterPort(pipeline.db.selectionOfRun(runId), pipeline.db.analysisOfRun(runId))(inputs, { onBatch() {}, onBatchError() {} });
    const all = [...verdicts.values()];
    expect(calls).toBe(0);
    expect(all.some((v) => v.keep === false)).toBe(true);
    expect(all.some((v) => v.keep === true)).toBe(true);
    expect(verdicts.size).toBe(survivors.length);
  });

  it('throws for a missing run', async () => {
    await expect(replayWriterInput('no-such-run')).rejects.toThrow(/run no-such-run not found/i);
  });

  it('throws for a run with no surviving posts', { timeout: 30_000 }, async () => {
    const texts = SENTENCES.slice(0, 2).map((s) => `${s} [noise]`);
    const { runId } = await storeRun('no-survivors', [], corpusWorld(texts));
    await expect(replayWriterInput(runId)).rejects.toThrow(/No posts survived filtering/);
  });
});
