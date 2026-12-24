/**
 * Made tests/fixtures/frozen/database.sql, the database tests/recorded/ was recorded on. It
 * stores invented data through the unchanged functions of v0.3.1 and dumps the result as SQL,
 * with every rowid, because the API shows a post's rowid as its id.
 *
 *   npx tsx scripts/make-frozen-db.ts
 *
 * It writes the database of version 0, so it works only with the code of v0.3.1: copy it into a
 * checkout of that tag. It is not moved over to collections.
 *
 * Kept as the record of how the database was made. The recorded answers are frozen: do not run
 * it on later code, and do not record them again.
 *
 * The queries of v0.3.1 leave ties to SQLite's plan, so the data has ties in every list, and rows
 * go in shuffled, so that no other order (insertion, id, message number) gives the same answer.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChannelRecord, ChannelStatus, DigestDoc, DigestMeta, Id, LlmVerdict, JevVerdict, RunPhase, RunStats } from '../src/shared/types.js';

// A fixed clock and fixed random numbers, so that ids and timestamps are the same each time.
const RealDate = Date;
let clock = RealDate.parse('2025-05-01T08:00:00.000Z');
globalThis.Date = class extends RealDate {
  constructor(...args: any[]) {
    super(...((args.length === 0 ? [clock] : args) as [number]));
  }
  static override now(): number {
    return clock;
  }
} as DateConstructor;
let seed = 0x5eed;
Math.random = () => {
  seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff;
  return seed / 0x7fffffff;
};
/** Skips random numbers until the next id made at the same time sorts before `id`, so that the order of ids is not the order of insertion. */
function nextIdBelow(id: Id): void {
  for (;;) {
    const kept = seed;
    const next = Math.random().toString(36).slice(2, 10);
    seed = kept;
    if (next < id.slice(-8)) return;
    Math.random();
  }
}
const at = (iso: string) => void (clock = RealDate.parse(iso));
const unix = (iso: string) => RealDate.parse(iso) / 1000;

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-frozen-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

const db = await import('../src/server/db.js');
const { renderDigestHtml } = await import('../src/server/pipeline/renderer.js');
const { patchProject } = await import('../src/server/projects.js');

// ------------------------------------------------------------------ settings and secrets

db.setSetting('config:llm.reasoningEffort', 'medium');
db.setSetting('secret:telegram.apiId', '1234567');
db.setSetting('secret:telegram.apiHash', '0123456789abcdef0123456789abcdef');
db.setSetting('secret:telegram.phone', '+00000000000');
db.setSetting('secret:llm.apiKey', 'invented-openrouter-key-0000');

// ------------------------------------------------------------------ builders

const settings = { depth: 2, lookbackHours: 168, postsPerChannel: 100, maxChannelsTotal: 40, maxSimilarPerChannel: 10, language: 'en' };

function project(name: string, brief: object, over: object = {}): Id {
  return db.createProject({
    name,
    brief: brief as never,
    seeds: [{ tgId: '-1009000001', username: 'invented_seed', title: `${name} seed`, participants: 1200 }],
    settings: { ...settings, ...over },
  }).id;
}

interface RunOptions {
  projectId: Id;
  created: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  phase: RunPhase;
  error?: string | null;
  llmFilterUsed?: boolean;
  /** As the first release wrote it: no appVersion and no lookbackHours. */
  firstRelease?: boolean;
  lookbackHours?: number;
}

function run(o: RunOptions): Id {
  at(o.created);
  const stats = db.emptyStats();
  stats.models = { planner: 'invented/planner', filter: 'invented/filter', writer: 'invented/writer', jev: 'invented/jev' };
  if (!o.firstRelease) {
    stats.appVersion = '0.3.1';
    stats.lookbackHours = o.lookbackHours ?? 168;
  }
  const id = db.createRun(o.projectId, stats);
  stats.llmFilterUsed = o.llmFilterUsed ?? false;
  stats.funnel.channelsDiscovered = 9;
  stats.funnel.channelsFetched = 6;
  stats.funnel.postsFetched = 40;
  stats.cost.jevCalls = 3;
  stats.cost.jevCostUsd = 0.0012;
  stats.cost.totalUsd = 0.0345;
  stats.depthReached = 2;
  if (o.status !== 'running') {
    stats.finishedAt = new Date(clock + 312_000).toISOString();
    stats.durationMs = 312_000;
  }
  db.updateRun(id, { status: o.status, phase: o.phase, stats, error: o.error ?? null });
  return id;
}

function channel(runId: Id, tgId: string, username: string | null, depth: number, status: ChannelStatus, score: number | null, over: Partial<ChannelRecord> = {}) {
  db.upsertChannel(runId, {
    tgId,
    username,
    title: `Invented channel ${tgId.slice(-3)}`,
    about: score === null ? null : `Notes about rock pools, number ${tgId.slice(-3)}.`,
    participants: score === null ? null : 500 + Number(tgId.slice(-2)),
    depth,
    discoveredVia: depth === 0 ? null : '-1009000001',
    status,
    score,
    reason: status === 'gated_out' ? 'score below the threshold' : status === 'failed' ? 'CHANNEL_PRIVATE' : null,
    stats: { ...db.emptyChannelStats(), postsFetched: 8, postsAfterPrefilter: 5, meanRelevance: 0.61, keptRatio: 0.625 },
    ...over,
  });
}

const PREFILTER_REASONS = [
  'no_text', 'link_only', 'emoji_or_punctuation_only', 'too_short', 'language',
  'forward', 'low_views', 'ad_pattern', 'duplicate', 'near_duplicate',
];

const jev = (relevance: number, signal: number, kind: string | null, reason: string | null): JevVerdict => ({ relevance, signal, kind, keep: reason === null, reason });
const JEV: (JevVerdict | null)[] = [
  jev(0.92, 0.8, 'news', null),
  jev(0.92, 0.8, 'analysis', null), // ties with the one above, for the writer selection
  jev(0.2, 0.8, 'news', 'jev_off_topic'),
  jev(0.9, 0.1, 'news', 'jev_low_signal'),
  jev(0.8, 0.7, 'advert', 'jev_advert'),
  jev(0, 0, null, 'jev_refusal'),
  jev(0, 0, null, 'jev_error'),
  null, // the run stopped before Jev answered
  jev(0.75, 0.55, null, null),
];
const llm = (keep: boolean, importance: number, n: number): LlmVerdict => ({ keep, gist: `Invented gist ${n}: the tide was low.`, topic: 'field notes', importance });

interface Post {
  channelTgId: string;
  msgId: number;
  date: number;
}

interface PostOptions {
  judged?: boolean;
  filtered?: boolean;
  perDate?: number;
  /** The posts were edited since another run read the same messages. */
  edited?: boolean;
  /** Jev's answers, given in turn. */
  answers?: (JevVerdict | null)[];
}

/** Stores `count` posts over `channelIds`, with dates shared within and across channels. */
function posts(runId: Id, channelIds: string[], count: number, opts: PostOptions = {}): void {
  const answers = opts.answers ?? JEV;
  const perDate = opts.perDate ?? channelIds.length + 2;
  const all: (Post & { n: number })[] = [];
  for (let n = 0; n < count; n++) {
    all.push({
      n,
      channelTgId: channelIds[n % channelIds.length]!,
      msgId: 1000 + n,
      date: unix('2025-04-30T12:00:00Z') - Math.floor(n / perDate) * 3600,
    });
  }
  for (const p of shuffled(all)) {
    db.insertPosts(runId, [
      {
        ...p,
        text:
          p.n % 11 === 0
            ? `Наблюдение ${p.n}: отлив открыл "новую" заводь 🦀\nВторая строка <b>&</b>.`
            : `Field note ${p.n}: the low tide showed an anemone, a limpet and 'two' small crabs.${opts.edited ? ' Edited: three.' : ''}`,
        views: 100 + (p.n % 4) * 50 + (opts.edited ? 7 : 0),
        forwards: p.n % 3,
        isForward: p.n % 7 === 0,
        hasMedia: p.n % 5 === 0,
        links: p.n % 6 === 0 ? [`https://example.org/note/${p.n}`, 'https://example.org/"q"'] : [],
      },
    ]);
  }
  for (const p of shuffled(all)) {
    // Every third post is dropped, each time for the next reason, so ties mix kept and dropped.
    const dropped = p.n % 3 === 2;
    const verdict = dropped ? 'drop' : 'keep';
    db.setPrefilterVerdict(runId, p.channelTgId, p.msgId, verdict, dropped ? PREFILTER_REASONS[Math.floor(p.n / 3) % PREFILTER_REASONS.length]! : null);
    if (dropped || opts.judged === false) continue;
    const answer = answers[p.n % answers.length];
    if (!answer) continue;
    db.setJevVerdict(runId, p.channelTgId, p.msgId, answer);
    if (answer.keep && opts.filtered && p.n % 13 !== 0) {
      db.setLlmVerdict(runId, p.channelTgId, p.msgId, llm(p.n % 4 !== 1, 2 + (p.n % 3), p.n));
    }
  }
}

function events(runId: Id, extra = 0): void {
  const types = ['phase', 'channel', 'posts', 'prefilter', 'jev', 'llm', 'expand', 'log', 'cost', 'done', 'error'] as const;
  const levels = ['info', 'warn', 'error', 'success'] as const;
  for (let i = 0; i < types.length + extra; i++) {
    clock += 1000;
    db.appendEvent(runId, {
      type: i < types.length ? types[i]! : 'log',
      level: i < types.length ? levels[i % levels.length]! : 'info',
      message: i < types.length ? `Invented event ${i}: "step" done` : `e${i}`,
      ...(i < types.length && i % 2 === 0 ? { data: { step: i, names: ['a', 'b'] } } : {}),
    });
  }
}

/** The events of a run that went through `phases`, with the data that the run ledger gives them. */
function phaseEvents(runId: Id, phases: RunPhase[]): void {
  for (const phase of phases) {
    clock += 1000;
    db.appendEvent(runId, { type: 'phase', level: 'info', message: `Invented phase ${phase}`, data: { phase } });
  }
}

function digest(o: { projectId: Id; runId: Id | null; created: string; title: string; firstRelease?: boolean; postsConsidered?: number }): Id {
  at(o.created);
  const doc: DigestDoc = {
    title: o.title,
    subtitle: 'What the invented channels saw',
    summary: 'The tide was **low** and the pools were full. "Quoted" & <marked>.',
    themes: ['tides', 'crabs'],
    sections: [
      {
        id: 'what_happened',
        heading: 'What happened',
        blocks: [
          { type: 'paragraph', text: 'An anemone was **seen** twice.' },
          { type: 'bullets', items: ['One limpet', 'Two crabs'] },
          { type: 'numbered', items: ['First', 'Second'] },
          { type: 'quote', text: 'The pool was deeper than last year.', postId: 'q0' },
          { type: 'callout', title: 'Note', text: 'Check the tide table. Заводь 🦀' },
        ],
      },
    ],
    notable: [{ postId: 'q0', why: 'The first count.' }],
  };
  const meta: DigestMeta = {
    projectName: 'Name at the time of writing',
    topicStatement: 'Life in rock pools',
    windowFrom: '2025-04-23 12:00 UTC',
    windowTo: '2025-04-30 12:00 UTC',
    channelsCount: 6,
    postsConsidered: o.postsConsidered ?? 40,
    postsInDigest: 12,
    models: { writer: 'invented/writer', filter: o.firstRelease ? null : 'invented/filter', jev: 'invented/jev' },
    costUsd: 0.0345,
    generatedAt: '2025-04-30 12:05 UTC',
    depth: 2,
    ...(o.firstRelease ? {} : { appVersion: '0.3.1' }),
  };
  const source = { url: 'https://t.me/invented_pool/1001', channel: 'Invented channel 001', username: 'invented_pool', date: unix('2025-04-30T10:00:00Z'), views: 321, text: 'The pool was deeper than last year.' };
  const html = renderDigestHtml({ doc, meta, sources: new Map([['q0', source]]) });
  return db.createDigest({ projectId: o.projectId, runId: o.runId, title: doc.title, subtitle: doc.subtitle, summary: doc.summary, html, doc, meta }).id;
}

// ------------------------------------------------------------------ a project that is deleted again

// Its rows go in first and are deleted at the end, which leaves gaps in post and event ids.
at('2025-04-01T08:00:00Z');
const gone = project('Deleted again', { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] });
const goneRun = run({ projectId: gone, created: '2025-04-01T09:00:00Z', status: 'done', phase: 'done' });
channel(goneRun, '-1009000001', 'invented_seed', 0, 'fetched', 0.5);
posts(goneRun, ['-1009000001'], 5);
events(goneRun);

// ------------------------------------------------------------------ projects

at('2025-04-02T08:00:00Z');
// A brief as the first release stored it: no coverage, sections, filter rules or source note.
const pools = project('Rock pools', {
  description: 'Channels of people who watch rock pools',
  answers: [{ questionId: 'q1', question: 'Which coast?', answer: 'Any' }],
  keywords: ['rock pool', 'tide'],
  topicStatement: 'Life in rock pools',
  exclusions: ['memes'],
});
at('2025-04-03T08:00:00Z');
const gardens = project(
  'Allotment gardens',
  {
    description: 'Channels about allotments',
    answers: [{ questionId: 'q1', question: 'Which plants?', answer: 'Beans', round: 1, how: 'own', target: 'brief.coverage' }],
    keywords: ['allotment'],
    topicStatement: 'Growing food on allotments',
    coverage: ['Sowing', 'Pests'],
    sections: ['Sowing', 'Pests', 'Harvest'],
    filterRules: ['Drop posts that sell something'],
    sourceNote: 'Hobby gardeners.',
    roundNotes: ['Asked about plants'],
  },
  { language: '', reasoningEffort: 'high' },
);
// Created in the same millisecond as the gardens.
const trains = project('Night trains', { description: 'Sleeper services', answers: [], keywords: [], topicStatement: 'Night trains', exclusions: [] });

// ------------------------------------------------------------------ runs of the rock pools

const NAMED = '-1009000001';
const PRIVATE = '-1009000002';
const PLAIN = '7003';

/** Every status, with ties on depth and score, with and without a username, listed in no natural order. */
function fullBubble(runId: Id): void {
  channel(runId, '-1009000005', 'invented_reef', 1, 'expanded', 0.5);
  channel(runId, NAMED, 'invented_pool', 0, 'expanded', 0.9);
  channel(runId, '-1009000009', null, 2, 'queued', null);
  channel(runId, PLAIN, null, 1, 'fetched', 0.5);
  channel(runId, '-1009000004', 'invented_kelp', 1, 'gated_out', 0.2);
  channel(runId, '-1009000008', 'invented_sand', 2, 'skipped', null);
  channel(runId, PRIVATE, null, 1, 'fetched', 0.5);
  channel(runId, '-1009000007', 'invented_cliff', 2, 'joined', 0);
  channel(runId, '-1009000006', 'invented_wrack', 1, 'failed', null);
  channel(runId, '-1009000003', 'invented_spray', 0, 'fetched', 0.9);
  // A later upsert that carries nulls keeps what was there.
  channel(runId, NAMED, 'invented_pool', 0, 'expanded', null, { about: null, participants: null });
  for (const [from, to] of [
    [PLAIN, NAMED], [NAMED, '-1009000005'], [NAMED, PRIVATE], ['-1009000005', '-1009000009'],
    [NAMED, '-1009000004'], [PRIVATE, '-1009000007'], [NAMED, PLAIN], ['-1009000003', '-1009000008'], [PRIVATE, NAMED],
  ] as const) {
    db.addEdge(runId, from, to);
  }
}

const finished = run({ projectId: pools, created: '2025-04-10T09:00:00Z', status: 'done', phase: 'done', llmFilterUsed: true });
fullBubble(finished);
posts(finished, [PRIVATE, NAMED, PLAIN, '-1009000005'], 60, { filtered: true });
events(finished);
db.updateRun(finished, { digestId: digest({ projectId: pools, runId: finished, created: '2025-04-10T09:10:00Z', title: 'Low tide, full pools' }) });

// As the first release wrote it, and created in the same millisecond as the failed run below.
const first = run({ projectId: pools, created: '2025-04-12T09:00:00Z', status: 'done', phase: 'done', firstRelease: true });
channel(first, PLAIN, null, 1, 'fetched', 0.4);
channel(first, NAMED, 'invented_pool', 0, 'expanded', 0.4);
posts(first, [PLAIN, NAMED], 24);
events(first);

nextIdBelow(first);
const failed = run({ projectId: pools, created: '2025-04-12T09:00:00Z', status: 'failed', phase: 'failed', error: 'The writer model is down.' });
fullBubble(failed);
posts(failed, [NAMED, PRIVATE], 30);
events(failed);

db.updateRun(first, { digestId: digest({ projectId: pools, runId: first, created: '2025-04-12T09:10:00Z', title: 'An older digest', firstRelease: true }) });

// More posts than the default limit of 300, and more events than the 2000 that are sent.
const big = run({ projectId: pools, created: '2025-04-14T09:00:00Z', status: 'done', phase: 'done', firstRelease: true });
channel(big, PRIVATE, null, 1, 'fetched', 0.7);
channel(big, NAMED, 'invented_pool', 0, 'expanded', 0.7);
posts(big, [NAMED, PRIVATE], 320, { perDate: 7 });
events(big, 1995);
db.updateRun(big, { digestId: digest({ projectId: pools, runId: big, created: '2025-04-14T09:10:00Z', title: 'A long week', postsConsidered: 320 }) });

// ------------------------------------------------------------------ runs of the gardens

const cancelled = run({ projectId: gardens, created: '2025-04-15T09:00:00Z', status: 'cancelled', phase: 'cancelled' });
channel(cancelled, PLAIN, null, 1, 'queued', null);
channel(cancelled, NAMED, 'invented_seed', 0, 'fetched', 0.6);
db.addEdge(cancelled, NAMED, PLAIN);
posts(cancelled, [NAMED], 9, { judged: false });
events(cancelled);

// The server stopped in the middle of it: it still says "running", and part of it is judged.
const interrupted = run({ projectId: gardens, created: '2025-04-16T09:00:00Z', status: 'running', phase: 'llm_filter', llmFilterUsed: true, lookbackHours: 48 });
fullBubble(interrupted);
posts(interrupted, [PLAIN, PRIVATE, NAMED], 21, { filtered: true });
events(interrupted);

const withoutPosts = run({ projectId: gardens, created: '2025-04-17T09:00:00Z', status: 'failed', phase: 'failed', error: 'None of the seed channels could be resolved.' });
events(withoutPosts);

// ------------------------------------------------------------------ digests without a run

// All in the same millisecond: two in one project, whose list has its own index, and one in another.
const swap = digest({ projectId: gardens, runId: null, created: '2025-04-18T09:00:00Z', title: 'Seed swap notes' });
nextIdBelow(swap);
digest({ projectId: gardens, runId: 'run_gone', created: '2025-04-18T09:00:00Z', title: 'Its run is gone' });
digest({ projectId: pools, runId: null, created: '2025-04-18T09:00:00Z', title: 'It never had a run' });

// ------------------------------------------------------------------ more runs than GET /api/runs returns

// 100 are returned. They are older than the runs above, three share each time, and the cut falls
// between two runs of one time.
for (let i = 0; i < 99; i++) {
  run({ projectId: trains, created: new RealDate(RealDate.parse('2025-04-05T00:00:00Z') + Math.floor((shuffledIndex(i) + 1) / 3) * 60_000).toISOString(), status: 'failed', phase: 'failed', error: `Invented failure ${i}` });
}
function shuffledIndex(i: number): number {
  return (i * 40) % 99;
}

// ------------------------------------------------------------------ a project that was changed after some of its runs

at('2025-04-04T08:00:00Z');
const harbours = project('Harbour walls', { description: 'Who lives on harbour walls', answers: [], keywords: ['harbour'], topicStatement: 'Life on harbour walls', exclusions: ['boat sales'] });

// The filter model gave its verdicts, then the writer failed: verdicts without a digest.
const writerFailed = run({ projectId: harbours, created: '2025-04-19T09:00:00Z', status: 'failed', phase: 'failed', error: 'The writer model gave no digest.', llmFilterUsed: true, firstRelease: true });
fullBubble(writerFailed);
posts(writerFailed, [NAMED, PLAIN], 18, { filtered: true });
phaseEvents(writerFailed, ['resolve_seeds', 'crawl', 'jev', 'llm_filter', 'write']);

// The walk ended, every post was judged and none was kept.
const nothingKept = run({ projectId: harbours, created: '2025-04-19T10:00:00Z', status: 'failed', phase: 'failed', error: 'No posts survived filtering.' });
channel(nothingKept, NAMED, 'invented_seed', 0, 'gated_out', 0.1);
posts(nothingKept, [NAMED], 7, { answers: [jev(0.1, 0.9, 'off_topic', 'jev_off_topic'), jev(0.8, 0.9, 'promotion', 'jev_promotion')] });
phaseEvents(nothingKept, ['resolve_seeds', 'crawl', 'jev']);

at('2025-04-20T08:00:00Z');
const patched = patchProject(harbours, {
  brief: { description: 'Who lives on harbour walls', topicStatement: 'Mussels on harbour walls', coverage: ['Mussels'], filterRules: ['Drop posts about boats'] },
  seeds: [{ tgId: PRIVATE, username: 'invented_quay', title: 'Another seed' }],
  settings: { ...settings, depth: 1, lookbackHours: 24, language: 'de' },
});
if (!patched.ok) throw new Error('The project was not changed.');

// Its digest was deleted by v0.3.1, which leaves the run pointing at it and keeps the filter
// verdicts. It read messages that the first finished run had read too, and they were edited since.
const digestDeleted = run({ projectId: harbours, created: '2025-04-21T09:00:00Z', status: 'done', phase: 'done', llmFilterUsed: true, lookbackHours: 24 });
fullBubble(digestDeleted);
const WITHOUT_ROW = '-1009000042'; // no walk leaves posts of a channel without its row, but a list would show them
posts(digestDeleted, [PRIVATE, NAMED, PLAIN, WITHOUT_ROW], 40, { filtered: true, edited: true, answers: [...JEV].reverse() });
const odd = { channelTgId: NAMED, date: unix('2025-04-30T12:00:00Z'), views: 0, forwards: 0, isForward: false, hasMedia: true, links: [] };
db.insertPosts(digestDeleted, [
  { ...odd, msgId: 1, text: '' },
  { ...odd, msgId: 2, text: `A long note. ${'The tide came in. '.repeat(150)}` },
]);
db.setPrefilterVerdict(digestDeleted, NAMED, 1, 'drop', 'no_text');
db.setPrefilterVerdict(digestDeleted, NAMED, 2, 'keep', null);
// The keys in another order than the code gives them, and a number with every digit.
db.setJevVerdict(digestDeleted, NAMED, 2, { reason: null, keep: true, kind: 'opinion', signal: 0.6666666666666666, relevance: 0.8734159265358979 });
db.setLlmVerdict(digestDeleted, NAMED, 2, { importance: 5, topic: 'field notes', gist: 'A long note.', keep: true });
phaseEvents(digestDeleted, ['resolve_seeds', 'crawl', 'jev', 'llm_filter', 'write', 'proofread', 'render']);
const deletedDigest = digest({ projectId: harbours, runId: digestDeleted, created: '2025-04-21T09:10:00Z', title: 'Deleted again' });
db.updateRun(digestDeleted, { digestId: deletedDigest });
db.deleteDigest(deletedDigest);

// The server stopped in the walk: the last level was read and not judged, its finds are queued.
const stoppedInWalk = run({ projectId: harbours, created: '2025-04-22T09:00:00Z', status: 'running', phase: 'crawl', lookbackHours: 24 });
channel(stoppedInWalk, PRIVATE, null, 1, 'fetched', null);
channel(stoppedInWalk, NAMED, 'invented_seed', 0, 'expanded', 0.8);
channel(stoppedInWalk, PLAIN, null, 1, 'queued', null);
db.addEdge(stoppedInWalk, NAMED, PRIVATE);
db.addEdge(stoppedInWalk, NAMED, PLAIN);
posts(stoppedInWalk, [NAMED, PRIVATE], 12, { answers: [JEV[0]!, null] });
phaseEvents(stoppedInWalk, ['resolve_seeds', 'crawl', 'jev', 'crawl']);

// The server stopped after the digest was stored and before the run pointed at it.
const stoppedAtTheEnd = run({ projectId: harbours, created: '2025-04-23T09:00:00Z', status: 'running', phase: 'render', lookbackHours: 24 });
channel(stoppedAtTheEnd, NAMED, 'invented_seed', 0, 'fetched', 0.8);
posts(stoppedAtTheEnd, [NAMED], 6);
phaseEvents(stoppedAtTheEnd, ['resolve_seeds', 'crawl', 'jev', 'write', 'proofread', 'render']);
digest({ projectId: harbours, runId: stoppedAtTheEnd, created: '2025-04-23T09:10:00Z', title: 'Stored, but its run does not know' });

// Cancelled before a post was read: channels and nothing else.
const cancelledEarly = run({ projectId: harbours, created: '2025-04-24T09:00:00Z', status: 'cancelled', phase: 'cancelled', lookbackHours: 24 });
channel(cancelledEarly, NAMED, 'invented_seed', 0, 'queued', null);
channel(cancelledEarly, PRIVATE, 'invented_quay', 0, 'queued', null);
phaseEvents(cancelledEarly, ['resolve_seeds']);

db.deleteProject(gone);

// ------------------------------------------------------------------ dump

const source = db.getDb();
const literal = (table: string) =>
  (source.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const out: string[] = ['-- Made by scripts/make-frozen-db.ts with the code of v0.3.1. Invented data only. Frozen.', 'BEGIN;'];
const schema = source.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all() as { type: string; name: string; sql: string }[];
for (const item of schema) out.push(`${item.sql};`);
for (const { name } of schema.filter((s) => s.type === 'table')) {
  const columns = literal(name);
  const quoted = columns.map((c) => `quote(${c})`).join(` || ',' || `);
  const rows = source.prepare(`SELECT rowid AS id, ${quoted} AS v FROM ${name} ORDER BY rowid`).all() as { id: number; v: string }[];
  for (const row of rows) out.push(`INSERT INTO ${name} (rowid,${columns.join(',')}) VALUES (${row.id},${row.v});`);
}
out.push('DELETE FROM sqlite_sequence;');
for (const row of source.prepare('SELECT quote(name) AS n, seq FROM sqlite_sequence').all() as { n: string; seq: number }[]) {
  out.push(`INSERT INTO sqlite_sequence (name,seq) VALUES (${row.n},${row.seq});`);
}
out.push('COMMIT;');
const file = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database.sql');
fs.writeFileSync(file, `${out.join('\n')}\n`);
source.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${file}: ${out.length} lines`);
