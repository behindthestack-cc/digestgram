import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// The fixture computes `now` when it is imported, so freeze Date first. Only Date is
// faked: the run loop is async and waitForRun polls on real timers.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import {
  channel,
  defaultWorld,
  good,
  loadPipeline,
  patchedConfig,
  setWorld,
  tmp,
  waitForRun,
  type Pipeline,
  type World,
} from './fixtures/bubble.js';

/**
 * The golden oracle for digest corpus selection. Each scenario drives a whole run through
 * the bubble fixture and compares, against committed JSON (tests/golden/digest-corpus/<scenario>.json):
 *  - every outbound chat call of the fixture's model fakes (model, messages, options),
 *    filter model and writer alike;
 *  - the stored filter verdict (llm_json) of every post;
 *  - the stored digest row (document, meta, HTML).
 *
 * Set CAPTURE_GOLDEN=1 (see scripts/capture-golden.ts) to write the files. Without it the
 * test only compares, and a missing golden file fails.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden', 'digest-corpus');
const CAPTURE = process.env.CAPTURE_GOLDEN === '1';

// ---------------------------------------------------------------- normalisation

const ID_KEYS = new Set(['id', 'runId', 'projectId', 'digestId', 'postId']);
const TIME_KEYS = new Set(['ts', 'createdAt', 'updatedAt', 'startedAt', 'finishedAt', 'durationMs']);

/** Replace ids and timestamps with placeholders, at any depth. Floats are left alone. */
function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== null && v !== undefined && ID_KEYS.has(k)) out[k] = '<id>';
      else if (v !== null && v !== undefined && TIME_KEYS.has(k)) out[k] = '<time>';
      else if (k === 'appVersion' && typeof v === 'string') out[k] = '<app-version>';
      else out[k] = normalise(v);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------- scenarios

interface Scenario {
  name: string;
  /** config.yaml text replacements, applied on top of the fixture's own */
  config: [string, string][];
  world: World;
  seeds: string[];
  depth: number;
}

/**
 * Distinct, prefilter-safe sentences: the prefilter drops near-duplicates across the whole
 * bubble, so every sentence has its own wording. The marks pin what the fake Jev answers.
 */
const SENTENCES = [
  'Grain exporters now face a revised tariff schedule starting in March, officials said on Tuesday.',
  'Capital buffers for mid-sized lenders will rise by half a point, according to the new draft rules.',
  'A famous mayor spent the weekend repainting a lighthouse and posting about the colour choices.',
  'The coach of the local team shared a long story about his grandmother and her garden tomatoes.',
  'Singer Lila posted twelve photos of her new couch, and fans argued over the cushions all night.',
  'Our chef tested seven soup recipes today; the pumpkin one with chilli was surprisingly good.',
  'Treasury auctioned ten-year bonds at a yield slightly above analyst forecasts this morning.',
  'The central bank board voted to change reserve requirements for commercial lenders next quarter.',
  'Exchanges will shorten settlement cycles for equities, cutting counterparty exposure noticeably.',
  'Unions and employers agreed on wage indexation tied to a trimmed inflation basket for two years.',
  'Senators approved a carbon price floor that phases in over five annual steps from January.',
  'The competition court opened a second-phase review of the proposed grocery chain merger.',
  'A port authority lowered container handling fees for off-peak night shifts beginning in April.',
  'The fuel subsidy programme gets an extra budget line, and households will see it on bills.',
  'A streamer reviewed sofas for three hours and concluded that corduroy is the future of seating.',
  'Footballer Marco described his summer holiday itinerary, including two ferries and a mountain hut.',
  'Insurance supervisors asked life insurers to hold larger reserves against longevity risk.',
  'Parliament passed a bill that links pension indexing to wage growth rather than consumer prices.',
  'Archaeologists in the valley uncovered a Roman bathhouse with intact mosaics under a potato field.',
  'Ferry operators on the northern lakes will switch to winter timetables two weeks earlier than planned.',
  'A viral clip of a cat riding a robot vacuum has passed forty million views over the holiday.',
  'Beekeepers reported a record honey harvest, crediting a mild spring and unusually long flowering season.',
  'The national airline won licences for six new long-haul routes after a lengthy regulatory review.',
];
let n = 0;
function story(marks = ''): string {
  const sentence = SENTENCES[n++];
  if (!sentence) throw new Error('out of sentences');
  return `${sentence} ${marks}`.trim();
}

function worldOf(
  chans: [string, string, string][],
  posts: Record<string, { text: string; views: number }[]>,
  similar: Record<string, string[]> = {},
): World {
  return {
    channels: Object.fromEntries(chans.map(([id, username, title]) => [username, channel(id, username, title)])),
    similar,
    posts,
  };
}

const PIN_JEV: [string, string] = ['maxConcurrency: 4', 'maxConcurrency: 1'];
const HIGH = '[rel=0.9] [sig=2.4]';
const LOW = '[rel=0.2] [sig=0.3]';

/**
 * One channel with eight surviving posts whose rank order differs from their view order,
 * so the rank, the filter's importance and the writer selection all have something to do.
 * `extra` marks are appended to the given post indexes.
 */
function corpusWorld(extra: Record<number, string> = {}): World {
  n = 0;
  // Posts 2, 3 and 4 sit within 0.002 of each other in rank, so a small change in either
  // weight of the rank reorders them. The rest are well apart.
  const marks = [
    '[rel=0.9] [sig=2.4]',
    '[rel=0.6] [sig=1.5]',
    '[rel=0.56] [sig=3.0]',
    '[rel=0.99] [sig=1.95]',
    '[rel=0.987] [sig=1.95]',
    '[rel=0.7] [sig=1.2]',
    '[rel=0.85] [sig=2.2]',
    '[rel=0.95] [sig=1.4]',
  ];
  const views = [3000, 9000, 4000, 8000, 5000, 7000, 6000, 2000];
  return worldOf(
    [['60', 'corpus', 'Corpus']],
    {
      corpus: marks.map((m, i) => ({ text: story(`${m}${extra[i] ? ` ${extra[i]}` : ''}`), views: views[i] as number })),
    },
  );
}

const FILTER_KEEPS_NOTHING: [string, string] = ['filterBatchPosts: 10', 'filterBatchPosts: 1'];
const STAGE_NEVER: [string, string] = ['filterStage: always', 'filterStage: never'];

const SCENARIOS: Scenario[] = [
  // ---- the six walk scenarios, as in run.golden.test.ts
  {
    name: 'fixture-run',
    config: [PIN_JEV],
    world: defaultWorld,
    seeds: ['alpha'],
    depth: 2,
  },
  {
    name: 'gated-on-score',
    config: [PIN_JEV],
    seeds: ['weak'],
    depth: 1,
    world: (n = 0, worldOf(
      [
        ['10', 'weak', 'Weak'],
        ['11', 'kid', 'Kid'],
      ],
      {
        weak: [
          { text: story('[rel=0.6] [sig=1.2]'), views: 9000 },
          { text: story('[rel=0.6] [sig=1.2]'), views: 8000 },
          ...[7000, 6000, 5000, 4000, 3000, 2000].map((views) => ({
            text: story('[rel=0.05] [sig=0]'),
            views,
          })),
        ],
      },
      { weak: ['kid'] },
    )),
  },
  {
    name: 'exact-kept-count',
    config: [PIN_JEV],
    seeds: ['exact', 'short'],
    depth: 1,
    world: (n = 0, worldOf(
      [
        ['20', 'exact', 'Exact'],
        ['21', 'short', 'Short'],
        ['22', 'kid', 'Kid'],
      ],
      {
        exact: [
          { text: story(HIGH), views: 9000 },
          { text: story(HIGH), views: 8000 },
        ],
        short: [{ text: story(HIGH), views: 9000 }],
        kid: [{ text: story(HIGH), views: 5000 }],
      },
      { exact: ['kid'] },
    )),
  },
  {
    name: 'exact-score',
    config: [PIN_JEV, ['expandMinChannelScore: 0.35', 'expandMinChannelScore: 0.74']],
    seeds: ['edge'],
    depth: 1,
    world: (n = 0, worldOf(
      [
        ['30', 'edge', 'Edge'],
        ['31', 'kid', 'Kid'],
      ],
      {
        edge: [
          { text: story('[rel=0.8] [sig=2.4]'), views: 9000 },
          { text: story('[rel=0.8] [sig=2.4]'), views: 8000 },
        ],
        kid: [{ text: story(HIGH), views: 5000 }],
      },
      { edge: ['kid'] },
    )),
  },
  {
    name: 'gate-sample',
    config: [PIN_JEV, ['gateSamplePosts: 30', 'gateSamplePosts: 3']],
    seeds: ['sampled'],
    depth: 1,
    world: (n = 0, worldOf(
      [
        ['40', 'sampled', 'Sampled'],
        ['41', 'kid', 'Kid'],
      ],
      {
        sampled: [
          { text: story(HIGH), views: 9000 },
          { text: story(LOW), views: 8000 },
          { text: story(LOW), views: 7000 },
          { text: story(HIGH), views: 6000 },
          { text: story(HIGH), views: 5000 },
        ],
        kid: [{ text: story(HIGH), views: 5000 }],
      },
      { sampled: ['kid'] },
    )),
  },
  {
    name: 'empty-level',
    config: [PIN_JEV, ['expandMinKeptPosts: 2', 'expandMinKeptPosts: 0'], ['expandMinChannelScore: 0.35', 'expandMinChannelScore: 0']],
    seeds: ['void', 'silent'],
    depth: 1,
    world: worldOf(
      [
        ['50', 'void', 'Void'],
        ['51', 'silent', 'Silent'],
        ['52', 'kid', 'Kid'],
      ],
      {
        void: [
          { text: 'ok', views: 100 },
          { text: 'Реклама: скидка на курс по инвестициям только сегодня.', views: 90 },
        ],
        silent: [],
        kid: [{ text: good(1, 'never read'), views: 10 }],
      },
      { void: ['kid'], silent: ['kid'] },
    ),
  },
  // ---- the six selection branches
  {
    // 1. The filter model drops the first post of every batch; with batches of one it keeps nothing.
    name: 'filter-keeps-nothing',
    config: [PIN_JEV, FILTER_KEEPS_NOTHING],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 2. filterStage never: the writer reads the surviving posts directly.
    name: 'stage-never',
    config: [PIN_JEV, STAGE_NEVER],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 3. Auto-skip: the corpus is below autoSkipFilterMaxChars.
    name: 'auto-skip',
    config: [PIN_JEV, ['filterStage: always', 'filterStage: auto'], ['autoSkipFilterMaxChars: 12000', 'autoSkipFilterMaxChars: 100000']],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 4. Budget tripped: writerMaxInputChars equals the cost of the first two kept posts exactly
    //    (287 + 286, each with its 160 chars of overhead), so the third is refused.
    name: 'budget-tripped',
    config: [PIN_JEV, ['writerMaxInputChars: 60000', 'writerMaxInputChars: 573']],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 4b. The same, one char short of admitting a third post (287 + 286 + 289 = 862).
    name: 'budget-one-short',
    config: [PIN_JEV, ['writerMaxInputChars: 60000', 'writerMaxInputChars: 861']],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 5. Item cap: a small maxItemsForWriter.
    name: 'item-cap',
    config: [PIN_JEV, ['maxItemsForWriter: 60', 'maxItemsForWriter: 3']],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld(),
  },
  {
    // 6. A failed filter batch: the batch holding the marked post throws and fails open.
    name: 'failed-filter-batch',
    config: [PIN_JEV, ['filterBatchPosts: 10', 'filterBatchPosts: 4']],
    seeds: ['corpus'],
    depth: 1,
    world: corpusWorld({ 6: '[filter=fail]' }),
  },
];

// ---------------------------------------------------------------- the test

describe('digest corpus golden oracle', () => {
  let pipeline: Pipeline;
  let chatMock: ReturnType<typeof vi.mocked<Pipeline['llm']['chat']>>;

  beforeAll(async () => {
    pipeline = await loadPipeline();
    chatMock = vi.mocked(pipeline.llm.chat);
  });

  for (const scenario of SCENARIOS) {
    it(scenario.name, { timeout: 30_000 }, async () => {
      const { db, startRun } = pipeline;

      const file = path.join(tmp, `config-corpus-${scenario.name}.yaml`);
      fs.writeFileSync(file, patchedConfig(scenario.config));
      process.env.CONFIG_PATH = file;
      const { loadConfig } = await import('../src/server/config.js');
      loadConfig();
      setWorld(scenario.world);
      chatMock.mockClear();

      const project = db.createProject({
        name: `Corpus ${scenario.name}`,
        brief: {
          description: 'Channels about central banks and payments',
          answers: [],
          keywords: ['central bank'],
          topicStatement: 'Central bank policy and payment regulation',
          exclusions: ['memes'],
        },
        seeds: scenario.seeds.map((u) => {
          const c = scenario.world.channels[u] as ReturnType<typeof channel>;
          return { tgId: c.tgId, username: c.username, title: c.title, participants: c.participants };
        }),
        settings: {
          depth: scenario.depth,
          lookbackHours: 720,
          postsPerChannel: 50,
          maxChannelsTotal: 20,
          maxSimilarPerChannel: 10,
          language: 'en',
        },
      });

      const { runId } = await startRun(project.id);
      const run = await waitForRun(db, runId);

      const digest = run.digestId ? db.getDigest(run.digestId) : null;
      const posts = db
        .listPosts(runId, { stage: 'all', limit: 5000 })
        .map((p) => ({ channelTgId: p.channelTgId, msgId: p.msgId, llm: p.llm }))
        .sort((a, b) => a.channelTgId.localeCompare(b.channelTgId) || a.msgId - b.msgId);

      const actual = normalise({
        run: { status: run.status, error: run.error },
        chatCalls: chatMock.mock.calls.map(([opts]) => {
          const { model, system, user, ...options } = opts;
          return { model, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: user }], options };
        }),
        filterVerdicts: posts,
        digest: digest && { title: digest.title, subtitle: digest.subtitle, summary: digest.summary, doc: digest.doc, meta: digest.meta, html: digest.html },
      });
      // Round-trip through JSON so `undefined` keys compare the way the file does.
      const text = JSON.stringify(actual, null, 2) + '\n';

      const goldenFile = path.join(GOLDEN_DIR, `${scenario.name}.json`);
      if (CAPTURE) {
        fs.mkdirSync(GOLDEN_DIR, { recursive: true });
        fs.writeFileSync(goldenFile, text);
        return;
      }
      if (!fs.existsSync(goldenFile)) {
        throw new Error(`Golden file missing: ${goldenFile}. Capture it with scripts/capture-golden.ts.`);
      }
      expect(JSON.parse(text)).toEqual(JSON.parse(fs.readFileSync(goldenFile, 'utf8')));
    });
  }
});
