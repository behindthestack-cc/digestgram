import fs from 'node:fs';
import path from 'node:path';
import { expect, vi } from 'vitest';
import { channel, defaultWorld, now, patchedConfig, setWorld, tmp, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { normalise, PIN_JEV, recorded } from './runLedgerOracle.js';

/**
 * Shared machinery of the walk golden test (spec #17). Per scenario it records, against
 * tests/golden/walk/<scenario>.json:
 *  - the ordered call log: every Telegram mock call and every pause, in global call order;
 *  - the run row as read back after every update, the final row and the channel rows;
 *  - the ordered event stream;
 *  - the stored posts with their prefilter and Jev verdicts;
 *  - the bubble edges in insertion order (not sorted).
 * Ids and timestamps are normalised. Set CAPTURE_GOLDEN=1 (scripts/capture-golden.ts) to write
 * the files; without it a missing golden file fails.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden', 'walk');
const CAPTURE = process.env.CAPTURE_GOLDEN === '1';

/** runRowWrites at the moment of each sleep call, parallel to the sleep mock's calls. */
export const pauseWrites: number[] = [];

export interface SeedSpec {
  title: string;
  username: string | null;
  tgId?: string;
}

export interface WalkScenario {
  name: string;
  world: World;
  seeds: SeedSpec[];
  depth: number;
  maxChannelsTotal?: number;
  config?: [string, string][];
}

type CallEntry = { order: number; entry: Record<string, unknown> };

async function callLog(): Promise<Record<string, unknown>[]> {
  const tg = vi.mocked(await import('../../src/server/telegram.js'));
  const util = vi.mocked(await import('../../src/server/util.js'));
  const out: CallEntry[] = [];
  const uname = (ch: unknown) => (ch as { username: string }).username;
  const add = <A extends unknown[]>(mock: { mock: { calls: A[]; invocationCallOrder: number[] } }, f: (args: A, i: number) => Record<string, unknown>) =>
    mock.mock.calls.forEach((args, i) => out.push({ order: mock.mock.invocationCallOrder[i] as number, entry: f(args, i) }));
  add(tg.resolveChannel as never as { mock: { calls: [string][]; invocationCallOrder: number[] } }, ([u]) => ({ resolve: u }));
  add(tg.describeChannel as never as { mock: { calls: [unknown][]; invocationCallOrder: number[] } }, ([ch]) => ({ describe: uname(ch) }));
  add(tg.fetchPosts as never as { mock: { calls: [unknown, { limit: number; sinceUnix: number }][]; invocationCallOrder: number[] } }, ([ch, o]) => ({
    read: uname(ch),
    limit: o.limit,
    sinceOffset: o.sinceUnix - now,
  }));
  add(tg.similarChannels as never as { mock: { calls: [unknown, number][]; invocationCallOrder: number[] } }, ([ch, limit]) => ({ similar: uname(ch), limit }));
  add(util.sleep as never as { mock: { calls: [number][]; invocationCallOrder: number[] } }, ([ms], i) => ({ pause: ms, runRowWrites: pauseWrites[i] as number }));
  return out.sort((a, b) => a.order - b.order).map((c) => c.entry);
}

export async function runWalkScenario(pipeline: Pipeline, s: WalkScenario): Promise<void> {
  const { db, startRun } = pipeline;
  const file = path.join(tmp, `config-walk-${s.name}.yaml`);
  fs.writeFileSync(file, patchedConfig([PIN_JEV, ...(s.config ?? [])]));
  process.env.CONFIG_PATH = file;
  const { loadConfig } = await import('../../src/server/config.js');
  loadConfig();
  setWorld(s.world);

  const project = db.createProject({
    name: `Walk ${s.name}`,
    brief: {
      description: 'Channels about central banks and payments',
      answers: [],
      keywords: ['central bank'],
      topicStatement: 'Central bank policy and payment regulation',
      exclusions: ['memes'],
    },
    seeds: s.seeds.map((seed, i) => ({
      tgId: seed.tgId ?? String(900 + i),
      username: seed.username,
      title: seed.title,
      participants: 50_000,
    })),
    settings: {
      depth: s.depth,
      lookbackHours: 720,
      postsPerChannel: 50,
      maxChannelsTotal: s.maxChannelsTotal ?? 20,
      maxSimilarPerChannel: 10,
      language: 'en',
    },
  });

  // Fresh logs for this scenario (the mocks keep their implementations).
  const tg = vi.mocked(await import('../../src/server/telegram.js'));
  const util = vi.mocked(await import('../../src/server/util.js'));
  for (const m of [tg.resolveChannel, tg.describeChannel, tg.fetchPosts, tg.similarChannels, util.sleep]) m.mockClear();
  pauseWrites.length = 0;
  recorded.length = 0;

  const { runId } = await startRun(project.id);
  const run = await waitForRun(db, runId);

  const edges = db
    .getDb()
    .prepare('SELECT from_tg_id, to_tg_id FROM run_edges WHERE run_id = ? ORDER BY rowid')
    .all(runId) as { from_tg_id: string; to_tg_id: string }[];

  const actual = normalise({
    calls: await callLog(),
    rowsWritten: recorded,
    finalRow: { status: run.status, phase: run.phase, error: run.error, digestId: run.digestId, stats: run.stats },
    channels: db.listChannels(runId).map((c) => ({ username: c.username, depth: c.depth, status: c.status, score: c.score, reason: c.reason, stats: c.stats })),
    events: db.listEvents(runId).map(({ type, level, message, data }) => ({ type, level, message, data })),
    posts: db
      .listPosts(runId, { limit: 5000 })
      .sort((a, b) => (a.channelTgId === b.channelTgId ? a.msgId - b.msgId : a.channelTgId < b.channelTgId ? -1 : 1))
      .map((p) => ({ channel: p.channelTgId, msgId: p.msgId, text: p.text, prefilter: p.prefilter, prefilterReason: p.prefilterReason, jev: p.jev })),
    edges: edges.map((e) => ({ from: e.from_tg_id, to: e.to_tg_id })),
  });
  const text = JSON.stringify(actual, null, 2) + '\n';

  const goldenFile = path.join(GOLDEN_DIR, `${s.name}.json`);
  if (CAPTURE) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(goldenFile, text);
    return;
  }
  if (!fs.existsSync(goldenFile)) {
    throw new Error(`Golden file missing: ${goldenFile}. Capture it with scripts/capture-golden.ts.`);
  }
  expect(JSON.parse(text)).toEqual(JSON.parse(fs.readFileSync(goldenFile, 'utf8')));
}

// ---------------------------------------------------------------- scenario worlds

const HIGH = '[rel=0.9] [sig=2.4]';
/** Distinct wording, so the prefilter's near-duplicate check keeps every post. */
const SENTENCES = [
  'Grain exporters now face a revised tariff schedule starting in March, officials said on Tuesday.',
  'Capital buffers for mid-sized lenders will rise by half a point, according to the new draft rules.',
  'Treasury auctioned ten-year bonds at a yield slightly above analyst forecasts this morning.',
  'The central bank board voted to change reserve requirements for commercial lenders next quarter.',
  'Exchanges will shorten settlement cycles for equities, cutting counterparty exposure noticeably.',
  'Unions and employers agreed on wage indexation tied to a trimmed inflation basket for two years.',
  'Senators approved a carbon price floor that phases in over five annual steps from January.',
  'The competition court opened a second-phase review of the proposed grocery chain merger.',
  'A port authority lowered container handling fees for off-peak night shifts beginning in April.',
  'The fuel subsidy programme gets an extra budget line, and households will see it on bills.',
  'Insurance supervisors asked life insurers to hold larger reserves against longevity risk.',
  'Parliament passed a bill that links pension indexing to wage growth rather than consumer prices.',
  'The national airline won licences for six new long-haul routes after a lengthy regulatory review.',
  'Ferry operators on the northern lakes will switch to winter timetables two weeks earlier than planned.',
  'Beekeepers reported a record honey harvest, crediting a mild spring and unusually long flowering season.',
  'Archaeologists in the valley uncovered a Roman bathhouse with intact mosaics under a potato field.',
];
let sentenceN = 0;
/** Two distinctly worded, high-scoring posts, so the channel passes the expansion gate. */
function strong(): { text: string; views: number }[] {
  return [0, 1].map((i) => ({ text: `${SENTENCES[sentenceN++ % SENTENCES.length]} ${HIGH}`, views: 5000 - i * 1000 }));
}

let idN = 100;
function worldOf(names: string[], similar: Record<string, string[]>, extra: Partial<World['posts']> = {}): World {
  const channels: World['channels'] = {};
  const posts: World['posts'] = {};
  for (const n of names) {
    channels[n] = channel(String(idN++), n, n.toUpperCase());
    posts[n] = strong();
  }
  return { channels, similar, posts: { ...posts, ...(extra as World['posts']) } };
}

const seedOf = (w: World, u: string): SeedSpec => ({ title: (w.channels[u] as { title: string }).title, username: u, tgId: (w.channels[u] as { tgId: string }).tgId });

export function walkScenarios(): { scenario: WalkScenario; beforeStart?: 'fetch-throws-b' | 'similar-throws-a' | 'similar-throws-beta' }[] {
  sentenceN = 0;
  idN = 100;
  const out: ReturnType<typeof walkScenarios> = [];
  const add = (scenario: WalkScenario, beforeStart?: 'fetch-throws-b' | 'similar-throws-a' | 'similar-throws-beta') => out.push({ scenario, beforeStart });

  // 1. The default fixture run.
  add({ name: 'fixture-run', world: defaultWorld, seeds: [seedOf(defaultWorld, 'alpha')], depth: 2 });

  // 2. A seed without a username.
  const w2 = worldOf(['a', 'b'], { a: ['b'] });
  add({ name: 'seed-no-username', world: w2, seeds: [{ title: 'Ghost', username: null, tgId: '800' }, seedOf(w2, 'a')], depth: 1 });

  // 3. An unresolvable seed, the run continues.
  const w3 = worldOf(['a', 'b'], { a: ['b'] });
  add({ name: 'seed-unresolvable', world: w3, seeds: [{ title: 'Missing', username: 'missing', tgId: '801' }, seedOf(w3, 'a')], depth: 1 });

  // 4. No seed resolvable: the run fails.
  const w4 = worldOf(['a'], {});
  add({ name: 'no-seeds', world: w4, seeds: [{ title: 'Missing', username: 'missing', tgId: '801' }], depth: 1 });

  // 5. A post fetch that throws.
  const w5 = worldOf(['a', 'b', 'c'], { a: ['b', 'c'] });
  add({ name: 'fetch-throws', world: w5, seeds: [seedOf(w5, 'a')], depth: 1 }, 'fetch-throws-b');

  // 6. A channel without a username at expansion.
  const w6 = worldOf(['a'], { a: ['nameless'] });
  w6.channels.nameless = channel('777', '', 'Nameless');
  w6.posts[''] = strong();
  add({ name: 'no-username-at-expansion', world: w6, seeds: [seedOf(w6, 'a')], depth: 2 });

  // 7. The channel cap reached; edges still written.
  const w7 = worldOf(['a', 'b', 'c', 'd', 'e'], { a: ['b', 'c', 'd', 'e'] });
  add({ name: 'channel-cap', world: w7, seeds: [seedOf(w7, 'a')], depth: 1, maxChannelsTotal: 3 });

  // 8. The join cap: a fails (not counted), b expands, c is refused.
  const w8 = worldOf(['a', 'b', 'c', 'd'], { a: ['d'], b: ['d'], c: ['d'] });
  add(
    { name: 'join-cap', world: w8, seeds: ['a', 'b', 'c'].map((u) => seedOf(w8, u)), depth: 1, config: [['maxJoinsPerRun: 40', 'maxJoinsPerRun: 1']] },
    'similar-throws-a',
  );

  // 9. A candidate already read: b suggests the seed back.
  const w9 = worldOf(['a', 'b'], { a: ['b'], b: ['a'] });
  add({ name: 'candidate-already-read', world: w9, seeds: [seedOf(w9, 'a')], depth: 2 });

  // 10. A candidate already queued: a suggests b twice.
  const w10 = worldOf(['a', 'b'], { a: ['b', 'b'] });
  add({ name: 'candidate-already-queued', world: w10, seeds: [seedOf(w10, 'a')], depth: 1 });

  // 11. A channel suggested twice in one level (by two channels).
  const w11 = worldOf(['a', 'b', 'd'], { a: ['d'], b: ['d'] });
  add({ name: 'suggested-twice-in-level', world: w11, seeds: [seedOf(w11, 'a'), seedOf(w11, 'b')], depth: 1 });

  // 12. A duplicate seed.
  const w12 = worldOf(['a', 'b'], { a: ['b'] });
  add({ name: 'duplicate-seed', world: w12, seeds: [seedOf(w12, 'a'), seedOf(w12, 'a')], depth: 1 });

  // 13. Expansion refused: beta's similar-channels call throws.
  add({ name: 'expansion-refused', world: defaultWorld, seeds: [seedOf(defaultWorld, 'alpha')], depth: 2 }, 'similar-throws-beta');

  return out;
}
