import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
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
 * The golden oracle for the expansion gate. Each scenario drives a whole run through the
 * bubble fixture and compares the stored channel rows, the run's stored stats and the
 * ordered event stream against committed JSON (tests/golden/<scenario>.json).
 *
 * Set CAPTURE_GOLDEN=1 (see scripts/capture-golden.ts) to write the files. Without it the
 * test only compares, and a missing golden file fails.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden');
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

const SCENARIOS: Scenario[] = [
  {
    // 1. The fixture run the integration test uses.
    name: 'fixture-run',
    config: [PIN_JEV],
    world: defaultWorld,
    seeds: ['alpha'],
    depth: 2,
  },
  {
    // 2. Passes the kept-count check (2 of 2) but is gated out on channel score.
    name: 'gated-on-score',
    config: [PIN_JEV],
    seeds: ['weak'],
    depth: 1,
    world: worldOf(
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
    ),
  },
  {
    // 3. Exactly expandMinKeptPosts (2) surviving posts passes; one fewer is gated out.
    name: 'exact-kept-count',
    config: [PIN_JEV],
    seeds: ['exact', 'short'],
    depth: 1,
    world: worldOf(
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
    ),
  },
  {
    // 4. The channel score equals expandMinChannelScore exactly (0.5*0.8 + 0.3*0.8 + 0.2*0.5 = 0.74).
    name: 'exact-score',
    config: [PIN_JEV, ['expandMinChannelScore: 0.35', 'expandMinChannelScore: 0.74']],
    seeds: ['edge'],
    depth: 1,
    world: worldOf(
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
    ),
  },
  {
    // 5. Gate-sample slicing: sample of 3 posts out of 5 classified; relevance differs inside and outside it.
    name: 'gate-sample',
    config: [PIN_JEV, ['gateSamplePosts: 30', 'gateSamplePosts: 3']],
    seeds: ['sampled'],
    depth: 1,
    world: worldOf(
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
    ),
  },
  {
    // 6. An empty level: nothing passes the prefilter, and both thresholds are 0.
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
];

// ---------------------------------------------------------------- the test

describe('expansion gate golden oracle', () => {
  let pipeline: Pipeline;

  beforeAll(async () => {
    pipeline = await loadPipeline();
  });

  for (const scenario of SCENARIOS) {
    it(scenario.name, { timeout: 30_000 }, async () => {
      const { db, startRun } = pipeline;

      const file = path.join(tmp, `config-${scenario.name}.yaml`);
      fs.writeFileSync(file, patchedConfig(scenario.config));
      process.env.CONFIG_PATH = file;
      const { loadConfig } = await import('../src/server/config.js');
      loadConfig();
      setWorld(scenario.world);

      const project = db.createProject({
        name: `Golden ${scenario.name}`,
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

      const actual = normalise({
        run: { status: run.status, phase: run.phase, error: run.error, digestId: run.digestId, stats: run.stats },
        channels: db.listChannels(runId),
        events: db.listEvents(runId).map(({ type, level, message, data }) => ({ type, level, message, data })),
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
