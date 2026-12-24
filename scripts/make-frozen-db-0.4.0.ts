/**
 * Made tests/fixtures/frozen/database-0.4.0.sql, the database that release 0.4.0 leaves: version 1,
 * with its snapshots. It runs the unchanged pipeline of v0.4.0 with an invented Telegram and
 * invented models, so every verdict, state and snapshot is the one 0.4.0's own prefilter,
 * thresholds and code give, and dumps the result as SQL.
 *
 * It works only with the code of v0.4.0: copy it into a checkout of that tag and run it there.
 *
 *   git archive v0.4.0 | tar -x -C <dir>    # then, in <dir>, with node_modules:
 *   npx tsx scripts/make-frozen-db-0.4.0.ts
 *
 * Kept as the record of how the database was made. The fixture is frozen: do not run this on later
 * code, and do not make it again. Later tickets lean on what is in it, listed below.
 *
 * Two projects ("Rock pools", "Night trains"), a third whose seed doesn't exist, and these runs:
 *  A finished, with digest; posts in Persian, Arabic, Russian, Ukrainian, Spanish, Turkish and
 *    English, one date in several channels, refusals of Jev, every kind of prefilter drop
 *  B finished collection, selection in which one of Jev's requests failed
 *  C the writer failed after the filter model ran: an unfinished analysis
 *  D finished, and its digest was deleted: a deleted analysis
 *  E cancelled during the walk: an incomplete collection
 *  F failed at the seeds: a collection that isn't worth showing
 *  G finished, and the project was changed afterwards
 */
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { Id } from '../src/shared/types.js';

// A fixed clock and fixed random numbers, so that ids and timestamps are the same each time.
const RealDate = Date;
let clock = RealDate.parse('2026-09-01T08:00:00.000Z');
globalThis.Date = class extends RealDate {
  constructor(...args: any[]) {
    super(...((args.length === 0 ? [clock] : args) as [number]));
  }
  static override now(): number {
    return clock;
  }
} as DateConstructor;
let seed = 0x0404;
Math.random = () => {
  seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff;
  return seed / 0x7fffffff;
};

// ------------------------------------------------------------------ the posts

interface Post {
  text: string;
  /** What the invented Jev says: P(relevant), signal 0..3 and kind. `refuse` answers with a refusal. */
  jev?: [number, number, string] | 'refuse';
  views?: number;
  forward?: boolean;
  media?: boolean;
  links?: string[];
}

const P: Record<string, Post> = {
  // Persian, with the invisible joiner and Persian letters
  fa1: { text: 'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀', jev: [0.93, 2.6, 'news'] },
  fa2: { text: 'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است', jev: [0.86, 2.1, 'analysis'] },
  fa3: { text: 'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است', jev: [0.41, 1.2, 'opinion'] },
  // Arabic, with Arabic kaf and yeh
  ar1: { text: 'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار', jev: [0.91, 2.4, 'news'] },
  ar2: { text: 'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊', jev: [0.88, 2.7, 'news'] },
  ar3: { text: 'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة', jev: [0.22, 0.8, 'other'] },
  // Russian, with ё and без ё
  ru1: { text: 'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было', jev: [0.9, 2.3, 'news'] },
  ru2: { text: 'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала', jev: [0.79, 1.9, 'news'] },
  ru3: { text: 'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили', jev: [0.3, 0.6, 'other'] },
  // Ukrainian
  uk1: { text: 'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами', jev: [0.89, 2.2, 'news'] },
  uk2: { text: 'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚', jev: [0.67, 1.7, 'analysis'] },
  // Spanish, with accents
  es1: { text: 'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños', jev: [0.94, 2.8, 'news'] },
  es2: { text: 'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto', jev: [0.72, 1.8, 'analysis'] },
  es3: { text: 'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras', jev: [0.57, 0.9, 'announcement'] },
  // Turkish
  tr1: { text: 'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü', jev: [0.83, 2.0, 'news'] },
  tr2: { text: 'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡', jev: [0.55, 1.05, 'news'] },
  // English
  en1: { text: 'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall', jev: [0.96, 2.9, 'news'] },
  en2: { text: 'Our count of limpets on the north ledge is up by a third since the spring survey 📈', jev: [0.81, 2.2, 'analysis'] },
  en3: { text: 'I still think rock pools are the best thing about winter walks, whatever anybody says', jev: [0.54, 1.3, 'opinion'] },
  en4: { text: 'A long note on how shore crabs hide in the weed while the water drains from the pool', jev: [0.56, 1.0, 'analysis'] },
  en5: { text: 'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week', jev: [0.7, 1.6, 'promotion'] },
  en6: { text: 'Completely unrelated: the football results of the village league from last Saturday', jev: [0.12, 1.4, 'off_topic'] },
  en7: { text: 'The meeting room has changed for this month, please look at the door before going in', jev: [0.6, 0.2, 'announcement'] },
  // Refusals of Jev
  no1: { text: 'Somebody posted a very odd story about the pier that the model would rather not judge', jev: 'refuse' },
  no2: { text: 'Странная история о причале, о которой модель предпочитает ничего не говорить вообще', jev: 'refuse' },
  // Dropped by the prefilter
  empty: { text: '', media: true },
  word: { text: 'Morning' },
  emoji: { text: '🌊🦀🐚' },
  link: { text: 'https://example.org/tides/monday', links: ['https://example.org/tides/monday'] },
  ad: { text: 'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today' },
  ad2: { text: 'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс' },
  near: { text: 'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall' },
  exact: { text: 'Our count of limpets on the north ledge is up by a third since the spring survey 📈' },
  forwarded: {
    text: 'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',
    jev: [0.62, 1.5, 'news'],
    forward: true,
    views: 90,
  },
};

const WORLD: Record<string, string[]> = {
  pool_watch: ['en1', 'fa1', 'ru1', 'es1', 'ar1', 'empty', 'word', 'emoji', 'link', 'ad', 'no1', 'en3', 'en6'],
  tide_notes: ['en2', 'fa2', 'ru2', 'es2', 'ar2', 'uk1', 'tr1', 'near', 'exact', 'en5', 'forwarded', 'no2', 'ru3'],
  shore_diary: ['uk2', 'tr2', 'es3', 'ar3', 'fa3', 'en4', 'en7', 'ad2'],
  quiet_cove: ['en6', 'ru3', 'ar3'],
};
const SIMILAR: Record<string, string[]> = { pool_watch: ['tide_notes', 'quiet_cove'], tide_notes: ['shore_diary'], quiet_cove: [], shore_diary: [] };
const IDS: Record<string, string> = { pool_watch: '-1008000001', tide_notes: '-1008000002', shore_diary: '7301', quiet_cove: '-1008000004' };
const channel = (username: string) => ({
  tgId: IDS[username]!,
  username,
  title: username.replace('_', ' '),
  participants: 300 + Number(IDS[username]!.slice(-1)) * 111,
  verified: false,
  about: `Invented notes of ${username.replace('_', ' ')}.`,
  entity: {},
});

// ------------------------------------------------------------------ the invented Telegram and models

/** What this run of the pipeline should go through. */
const act: { failJevOn?: string; writerFails?: boolean; cancelAt?: () => void; dropPosts?: boolean } = {};
const usage = { inputTokens: 700, outputTokens: 90, costUsd: 0.0002 };

(globalThis as any).fake = {
  status: async () => ({ hasCredentials: true, authorized: true, user: null, pendingAuth: false }),
  resolveChannel: async (username: string) => {
    clock += 1000;
    const name = username.replace(/^@/, '');
    if (!IDS[name]) throw new Error(`No channel ${name}`);
    return channel(name);
  },
  describeChannel: async (found: unknown) => found,
  similarChannels: async (of: { username: string }) => {
    clock += 1000;
    return SIMILAR[of.username]!.map(channel);
  },
  fetchPosts: async (of: { tgId: string; username: string }, opts: { sinceUnix: number }) => {
    clock += 1000;
    if (of.username === 'tide_notes') act.cancelAt?.();
    const newest = opts.sinceUnix + 100 * 3600;
    return WORLD[of.username]!.map((key, i) => {
      const p = P[key]!;
      return {
        channelTgId: of.tgId,
        msgId: 500 - i,
        date: newest - i * 3600, // the same hours in every channel
        text: p.text,
        views: p.views ?? 400 - i * 7,
        forwards: i % 3,
        isForward: p.forward ?? false,
        hasMedia: p.media ?? i % 5 === 0,
        links: p.links ?? [],
      };
    });
  },
  decide: async ({ state, questions }: { state: { posts: { id: string; text: string }[] }; questions: Record<string, unknown> }) => {
    clock += 2000;
    if (act.failJevOn && state.posts.some((p) => p.text === P[act.failJevOn!]!.text)) throw new Error('the invented model is down');
    const answers: Record<string, unknown> = {};
    for (const name of Object.keys(questions)) {
      const [what, id] = name.split('_') as [string, string];
      const text = state.posts.find((p) => p.id === id)!.text;
      const jev = Object.values(P).find((p) => p.text === text)!.jev!;
      if (jev === 'refuse') answers[name] = { type: 'refusal' };
      else if (what === 'rel') answers[name] = { type: 'noul', noul: jev[0] };
      else if (what === 'sig') answers[name] = { type: 'score', score: jev[1], confidence: 0.9 };
      else answers[name] = { type: 'choice', choice: jev[2], confidence: 0.9 };
    }
    return { model: 'invented/jev', usage, answers };
  },
  chat: async (opts: { model: string; system?: string; user: string }) => {
    clock += 2000;
    if (opts.system?.startsWith('You are a proofreader')) return { model: opts.model, usage, text: opts.user };
    if (opts.model === 'invented/filter') {
      const ids = [...opts.user.matchAll(/"id":\s*"(p\d+)"/g)].map((m) => m[1]);
      const items = ids.map((id, i) => ({ id, keep: i % 4 !== 3, gist: `Invented gist ${i}: the tide was low.`, topic: 'shore life', importance: 1 + (i % 5) }));
      return { model: opts.model, usage, text: JSON.stringify({ items }) };
    }
    if (act.writerFails) throw new Error('The writer model is down.');
    const text = JSON.stringify({
      title: 'Low tide, full pools',
      subtitle: 'What the invented channels saw',
      summary: 'Anemones, limpets and a mussel colony showed up as the water drew back.',
      themes: ['tides', 'shore life'],
      sections: [
        {
          id: 'what_happened',
          heading: 'What happened',
          blocks: [
            { type: 'paragraph', text: 'An anemone ledge was **uncovered**.' },
            { type: 'quote', text: 'Up by a third since spring.', postId: 'q0' },
          ],
        },
      ],
      notable: [{ postId: 'q0', why: 'The first count.' }],
    });
    return { model: opts.model, usage, text };
  },
};

// The Telegram and model modules are replaced by ones that call the invented ones above.
const fake = (names: string[]) => names.map((n) => `export const ${n} = (...a) => globalThis.fake.${n}(...a);`).join('\n');
const FAKES: Record<string, string> = {
  'telegram.ts': fake(['status', 'resolveChannel', 'describeChannel', 'similarChannels', 'fetchPosts']),
  'llm.ts': fake(['decide', 'chat']),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('real:')) return nextResolve(specifier.slice(5), context);
    const found = nextResolve(specifier, context);
    const name = Object.keys(FAKES).find((n) => found.url.endsWith(`/src/server/${n}`));
    if (!name || context.parentURL?.startsWith('fake:')) return found;
    return { url: `fake:${encodeURIComponent(found.url)}`, shortCircuit: true, format: 'module' };
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('fake:')) return nextLoad(url, context);
    const real = decodeURIComponent(url.slice(5));
    const name = Object.keys(FAKES).find((n) => real.endsWith(n))!;
    // What isn't replaced still comes from the module itself.
    return { format: 'module', shortCircuit: true, source: `export * from ${JSON.stringify(`real:${real}`)};\n${FAKES[name]}` };
  },
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-frozen-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
process.env.DOTENV_CONFIG_PATH = path.join(tmp, 'no.env');
// 0.4.0's own config file: only the paths, the model names, the size of Jev's requests and the
// filter stage differ. The prefilter and the thresholds are its own.
let config = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
for (const [from, to] of [
  ['./data/digestgram.sqlite', path.join(tmp, 'db.sqlite')],
  ['./data/telegram.session', path.join(tmp, 'telegram.session')],
  ['typesafe/jev-1.14', 'invented/jev'],
  ['plannerModel: minimax/minimax-m4', 'plannerModel: invented/planner'],
  ['filterModel: minimax/minimax-m3.1-flash', 'filterModel: invented/filter'],
  ['writerModel: minimax/minimax-m4', 'writerModel: invented/writer'],
  ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 8'],
  ['filterStage: auto', 'filterStage: always'],
] as const) {
  if (!config.includes(from)) throw new Error(`The config file has no "${from}".`);
  config = config.replace(from, to);
}
fs.writeFileSync(process.env.CONFIG_PATH, config);

const db = await import('../src/server/db.js');
const { startRun, cancelRun } = await import('../src/server/pipeline/run.js');
const { patchProject } = await import('../src/server/projects.js');

const at = (iso: string) => void (clock = RealDate.parse(iso));
const settings = { depth: 2, lookbackHours: 168, postsPerChannel: 100, maxChannelsTotal: 40, maxSimilarPerChannel: 10, language: 'en' };

function project(name: string, topicStatement: string, seeds: string[]): Id {
  return db.createProject({
    name,
    brief: {
      description: `${name}: invented`,
      answers: [],
      keywords: ['tide'],
      topicStatement,
      coverage: ['Tides', 'Shore animals'],
      sections: ['What happened', 'Signals', 'Notable'],
      filterRules: ['Drop posts that sell something'],
      sourceNote: 'Hobby observers.',
    } as never,
    seeds: seeds.map((s) => ({ tgId: IDS[s] ?? '-1008000099', username: s, title: s.replace('_', ' '), participants: 411 })),
    settings,
  }).id;
}

async function run(projectId: Id, when: string, how: Omit<typeof act, 'cancelAt'> & { cancel?: boolean } = {}): Promise<Id> {
  at(when);
  const { cancel, ...rest } = how;
  for (const key of Object.keys(act)) delete act[key as keyof typeof act];
  Object.assign(act, rest);
  const started = await startRun(projectId);
  if (cancel) act.cancelAt = () => void cancelRun(started.runId);
  while (db.getRun(started.runId)!.status === 'running') await new Promise((r) => setTimeout(r, 20));
  return started.runId;
}

at('2026-09-02T08:00:00Z');
db.setSetting('config:llm.reasoningEffort', 'medium');
const pools = project('Rock pools', 'Life in rock pools at low tide', ['pool_watch']);
at('2026-09-02T09:00:00Z');
const trains = project('Night trains', 'Life on harbour walls', ['pool_watch']);

const a = await run(pools, '2026-09-03T09:00:00Z');
const b = await run(pools, '2026-09-04T09:00:00Z', { failJevOn: 'en2' });
const c = await run(pools, '2026-09-05T09:00:00Z', { writerFails: true });
const d = await run(pools, '2026-09-06T09:00:00Z');
db.deleteDigest(db.getRun(d)!.digestId!);
const e = await run(trains, '2026-09-07T09:00:00Z', { cancel: true });
at('2026-09-08T08:00:00Z');
const lost = project('No such seeds', 'Nothing', ['nobody_here']);
const f = await run(lost, '2026-09-08T09:00:00Z');
const g = await run(trains, '2026-09-09T09:00:00Z');
at('2026-09-10T09:00:00Z');
const patched = patchProject(trains, {
  brief: { description: 'Night trains: invented', topicStatement: 'Mussels on harbour walls', coverage: ['Mussels'], filterRules: [] },
  settings: { ...settings, depth: 1, lookbackHours: 24, language: 'de' },
});
if (!patched.ok) throw new Error('The project was not changed.');

const source = db.getDb();
const summary = [a, b, c, d, e, f, g].map((id) => {
  const row = source
    .prepare(
      `SELECT r.status, c.status AS collection, s.status AS selection,
         (SELECT group_concat(status) FROM analyses WHERE selection_id = s.id) AS analyses,
         (SELECT count(*) FROM collection_posts WHERE collection_id = c.id) AS posts
       FROM runs r JOIN collections c ON c.id = r.collection_id JOIN selections s ON s.id = r.selection_id WHERE r.id = ?`,
    )
    .get(id);
  return { ...row };
});
console.table(summary);
console.table(
  source
    .prepare(`SELECT COALESCE(prefilter_reason, json_extract(jev_json, '$.reason'), 'kept') AS why, count(*) AS n FROM selection_posts GROUP BY 1 ORDER BY 1`)
    .all()
    .map((row) => ({ ...row })),
);

// ------------------------------------------------------------------ dump

const schema = source
  .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
  .all() as { type: string; name: string; sql: string }[];
const out: string[] = [
  '-- Made by scripts/make-frozen-db-0.4.0.ts with the code of v0.4.0. Invented data only. Frozen.',
  'PRAGMA foreign_keys = OFF;',
  'BEGIN;',
];
// The guard for old versions has a column that fails when a row is computed for it, so it is added
// after its row, as the conversion does.
const guard = schema.find((s) => s.name === 'run_posts' && s.sql.includes('GENERATED'))!;
const [bare, computed] = guard.sql.split(/, (?=prefilter GENERATED)/) as [string, string];
for (const item of schema) out.push(item === guard ? `${bare});` : `${item.sql};`);
for (const { name, sql } of schema.filter((s) => s.type === 'table')) {
  // Generated columns, as in the guard for old versions, are not listed and not stored.
  const columns = (source.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((col) => col.name);
  const quoted = columns.map((col) => `quote(${col})`).join(` || ',' || `);
  const rowid = !sql.includes('WITHOUT ROWID');
  const rows = source
    .prepare(`SELECT ${rowid ? 'rowid AS id, ' : ''}${quoted} AS v FROM ${name} ORDER BY ${rowid ? 'rowid' : '1'}`)
    .all() as { id?: number; v: string }[];
  for (const row of rows) {
    out.push(
      rowid
        ? `INSERT INTO ${name} (rowid,${columns.join(',')}) VALUES (${row.id},${row.v});`
        : `INSERT INTO ${name} (${columns.join(',')}) VALUES (${row.v});`,
    );
  }
}
out.push(`ALTER TABLE run_posts ADD COLUMN ${computed.replace(/\)$/, '')};`);
out.push('DELETE FROM sqlite_sequence;');
for (const row of source.prepare('SELECT quote(name) AS n, seq FROM sqlite_sequence').all() as { n: string; seq: number }[]) {
  out.push(`INSERT INTO sqlite_sequence (name,seq) VALUES (${row.n},${row.seq});`);
}
out.push('COMMIT;');
out.push(`PRAGMA user_version = ${(source.prepare('PRAGMA user_version').get() as { user_version: number }).user_version};`);
const file = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.4.0.sql');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `${out.join('\n')}\n`);
source.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${file}: ${out.length} lines`);
process.exit(0);
