import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { ChannelStats, RunEvent, RunStats } from '../src/shared/types.js';

type LedgerModule = typeof import('../src/server/pipeline/runLedger.js');
type RunLedger = import('../src/server/pipeline/runLedger.js').RunLedger;
type LedgerNode = import('../src/server/pipeline/runLedger.js').LedgerNode;

const MODELS = { planner: 'p', filter: 'f', writer: 'w', jev: 'j' };

describe('run ledger (through the temporary SQLite)', () => {
  let db: Pipeline['db'];
  let ledgerModule: LedgerModule;
  let projectId: string;

  beforeAll(async () => {
    ({ db } = await loadPipeline());
    ledgerModule = await import('../src/server/pipeline/runLedger.js');
    projectId = db.createProject({
      name: 'Ledger',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
      seeds: [],
      settings: {
        depth: 1,
        lookbackHours: 24,
        postsPerChannel: 10,
        maxChannelsTotal: 10,
        maxSimilarPerChannel: 5,
        language: 'en',
      },
    }).id;
  });

  const node = (id: string, depth = 0): LedgerNode => ({
    channel: { tgId: id, username: `u${id}`, title: `T${id}`, about: 'about', participants: 10 },
    depth,
    discoveredVia: depth ? '1' : null,
  });
  const fresh = () => {
    const runId = ledgerModule.createRun(projectId, MODELS);
    return { runId, ledger: ledgerModule.openRunLedger(runId) };
  };
  const events = (runId: string): RunEvent[] => db.listEvents(runId);
  const channelStats: ChannelStats = { postsFetched: 3, postsAfterPrefilter: 2, postsAfterJev: 1, meanRelevance: 0.5, meanSignal: 0.5, keptRatio: 0.5 };
  const gate = { tgId: '7', score: 0.4, stats: channelStats, expand: false as const, reason: 'weak' };

  it('createRun stores the models on a running run', () => {
    const { runId } = fresh();
    const run = db.getRun(runId)!;
    expect(run.status).toBe('running');
    expect(run.stats.models).toEqual(MODELS);
  });

  it('keeps the run cost total at exactly Jev cost plus chat cost', () => {
    const { runId, ledger } = fresh();
    ledger.chargeJev(2, { inputTokens: 100, outputTokens: 0, costUsd: 0.1 });
    ledger.chargeChat(1, { inputTokens: 10, outputTokens: 5, costUsd: 0.2 });
    ledger.chargeJev(1, { inputTokens: 50, outputTokens: 0, costUsd: 0.3 });
    ledger.chargeChat(3, { inputTokens: 1, outputTokens: 2, costUsd: 0.7 });
    const c = ledger.stats.cost;
    expect(c.jevCalls).toBe(3);
    expect(c.jevInputTokens).toBe(150);
    expect(c.chatCalls).toBe(4);
    expect(c.chatInputTokens).toBe(11);
    expect(c.chatOutputTokens).toBe(7);
    expect(c.jevCostUsd).toBe(0.1 + 0.3);
    expect(c.chatCostUsd).toBe(0.2 + 0.7);
    expect(c.totalUsd).toBe(0.1 + 0.3 + (0.2 + 0.7));
    expect(db.getRun(runId)!.stats.cost.totalUsd).toBe(0); // charges are not persisted until a checkpoint
    ledger.checkpoint();
    expect(db.getRun(runId)!.stats.cost.totalUsd).toBe(c.totalUsd);
  });

  it.each([
    ['discovered', 'queued', { channelsDiscovered: 1 }, (l: RunLedger, n: LedgerNode) => l.discovered(n)],
    [
      'read',
      'fetched',
      { channelsFetched: 1, postsFetched: 5, postsAfterPrefilter: 3 },
      (l: RunLedger, n: LedgerNode) => l.read(n, { postsFetched: 5, postsAfterPrefilter: 3 }),
    ],
    ['readFailed', 'failed', {}, (l: RunLedger, n: LedgerNode) => l.readFailed(n, 'boom')],
    ['gatedOut', 'gated_out', { channelsGatedOut: 1 }, (l: RunLedger, n: LedgerNode) => l.gatedOut(n, gate)],
    ['expansionRefused', 'gated_out', {}, (l: RunLedger, n: LedgerNode) => l.expansionRefused(n, gate, 'join cap reached')],
    ['expanded', 'expanded', { channelsExpanded: 1 }, (l: RunLedger, n: LedgerNode) => l.expanded(n, gate)],
    ['judgedAtLastLevel', 'fetched', {}, (l: RunLedger, n: LedgerNode) => l.judgedAtLastLevel(n, gate)],
  ])('%s writes one row, one mirroring channel event and its funnel count', (_name, status, counts, act) => {
    const { runId, ledger } = fresh();
    const before: RunStats['funnel'] = JSON.parse(JSON.stringify(ledger.stats.funnel));
    act(ledger, node('7'));
    const rows = db.listChannels(db.collectionOfRun(runId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe(status);
    const ch = events(runId).filter((e) => e.type === 'channel');
    expect(ch).toHaveLength(1);
    expect(ch[0]!.data).toMatchObject({ tgId: '7', status, title: 'T7', depth: 0, score: rows[0]!.score, reason: rows[0]!.reason });
    expect(ch[0]!.message).toBe(`T7 — ${status}`);
    expect(ledger.stats.funnel).toEqual({ ...before, ...Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, before[k as keyof RunStats['funnel']]! + v])) });
  });

  it('expansionRefused stores gated_out with its reason and does not count as gated out', () => {
    const { runId, ledger } = fresh();
    ledger.expansionRefused(node('8'), gate, 'no public username');
    expect(db.listChannels(db.collectionOfRun(runId))[0]).toMatchObject({ status: 'gated_out', reason: 'no public username', score: 0.4 });
    expect(ledger.stats.funnel.channelsGatedOut).toBe(0);
  });

  it('phase writes the phase alone and emits the labelled phase event', () => {
    const { runId, ledger } = fresh();
    ledger.phase('crawl');
    expect(db.getRun(runId)!.phase).toBe('crawl');
    expect(events(runId).at(-1)).toMatchObject({ type: 'phase', level: 'info', message: 'Walking the bubble', data: { phase: 'crawl' } });
  });

  it('post funnel methods write the historical fields', () => {
    const { ledger } = fresh();
    ledger.levelStarted(2);
    ledger.levelStarted(1);
    ledger.survived(3);
    ledger.survived(4);
    ledger.readingStarted(5, 1, 'test/reader');
    ledger.writerSelection(4, 2);
    expect(ledger.stats.depthReached).toBe(2);
    expect(ledger.stats.funnel.postsAfterJev).toBe(7);
    expect(ledger.stats.funnel.postsAfterLlm).toBe(5);
    expect(ledger.stats.llmFilterUsed).toBe(false);
    expect(ledger.stats.models.reader).toBe('test/reader');
    expect(ledger.stats.funnel).toMatchObject({ postsInDigest: 6, postsInFull: 4, postsAsGist: 2 });
  });

  it('done sets phase equal to status, stamps finish and duration, emits cost then done', () => {
    const { runId, ledger } = fresh();
    ledger.done('dg1');
    const run = db.getRun(runId)!;
    expect(run).toMatchObject({ status: 'done', phase: 'done', error: null });
    expect(run.stats.finishedAt).not.toBeNull();
    expect(run.stats.durationMs).toBeGreaterThanOrEqual(0);
    expect(events(runId).map((e) => e.type)).toEqual(['cost', 'done']);
  });

  it('fail sets phase failed, stores the error and emits two error events', () => {
    const { runId, ledger } = fresh();
    ledger.fail('kaput');
    const run = db.getRun(runId)!;
    expect(run).toMatchObject({ status: 'failed', phase: 'failed', error: 'kaput' });
    expect(run.stats.finishedAt).not.toBeNull();
    expect(run.stats.durationMs).not.toBeNull();
    const ev = events(runId);
    expect(ev.map((e) => [e.type, e.level, e.message])).toEqual([
      ['error', 'error', 'kaput'],
      ['error', 'error', 'kaput'],
    ]);
  });

  it('cancelled sets phase cancelled and emits the cancelled warning', () => {
    const { runId, ledger } = fresh();
    ledger.cancelled();
    const run = db.getRun(runId)!;
    expect(run).toMatchObject({ status: 'cancelled', phase: 'cancelled', digestId: null });
    expect(run.stats.finishedAt).not.toBeNull();
    expect(events(runId).at(-1)).toMatchObject({ type: 'error', level: 'warn', message: 'Run cancelled' });
  });

  it('cancelRequested is true after cancelRun, false after release, release is idempotent, other runs unaffected', () => {
    const a = fresh();
    const b = fresh();
    expect(a.ledger.cancelRequested()).toBe(false);
    ledgerModule.cancelRun(a.runId);
    expect(a.ledger.cancelRequested()).toBe(true);
    expect(b.ledger.cancelRequested()).toBe(false);
    a.ledger.release();
    a.ledger.release();
    expect(a.ledger.cancelRequested()).toBe(false);
  });
});
