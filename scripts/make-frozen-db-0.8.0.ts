/**
 * Made tests/fixtures/frozen/database-0.8.0.sql, the database that release 0.8.0 leaves: version 5.
 * It runs the unchanged app of v0.8.0, through its own routes, with an invented Telegram and invented
 * models, and dumps the result as SQL.
 *
 * It works only with the code of v0.8.0: copy it into a checkout of that tag and run it there.
 *
 *   git archive v0.8.0 | tar -x -C <dir>    # then, in <dir>, with node_modules:
 *   npx tsx scripts/make-frozen-db-0.8.0.ts
 *
 * Kept as the record of how the database was made. The fixture is frozen: do not run this on later
 * code, and do not make it again.
 *
 * What the one of 0.7.0 holds (see make-frozen-db-0.7.0.ts), made again with the app of 0.8.0 with the
 * scope check switched off, and a third project with scope checks: one that started beside a question,
 * one of a digest by its button, one with a question for the posts that the user wrote, where they said
 * of one left-out post that it matters and of another that it doesn't, and a selection made from one.
 */
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { Id } from '../src/shared/types.js';

// A fixed clock and fixed random numbers, so that ids and timestamps are the same each time, but for
// those from the first check on: it runs beside its question.
const RealDate = Date;
let clock = RealDate.parse('2026-12-01T08:00:00.000Z');
globalThis.Date = class extends RealDate {
  constructor(...args: any[]) {
    super(...((args.length === 0 ? [clock] : args) as [number]));
  }
  static override now(): number {
    return clock;
  }
} as DateConstructor;
let seed = 0x0505;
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

/** Comment and reaction counts, as 0.5.0 stored them: numbers, none, unknown, and kinds of reaction. */
const counts = (i: number) =>
  [
    { comments: 4, reactions: [{ kind: 'emoji', emoji: '🔥', count: 12 }, { kind: 'paid', count: 2 }] },
    { comments: 0, reactions: [] },
    { comments: 'none', reactions: [{ kind: 'custom', id: '77', count: 1 }] },
    { comments: 'unknown', reactions: 'unknown' },
  ][i % 4]!;

// ------------------------------------------------------------------ the invented Telegram and models

/** The post whose request to Jev fails, while there is one. */
const failing: { jev?: keyof typeof P } = {};

const usage = { inputTokens: 700, outputTokens: 90, costUsd: 0.0002 };

/** Invented comments, in the languages of the posts. "[support]", "[oppose]" and "[yes]" are what the invented Jev goes by. */
const SAID = [
  'کاملاً موافقم 👍 [support]',
  'این کار درستی نیست و باید دوباره بررسی شود [oppose]',
  'هذا القرار جاء متأخراً جداً لكنه أفضل من لا شيء [support] [yes]',
  'Согласен полностью [support]',
  'Ерунда какая-то, это всё выдумки людей, которые не жили у моря [oppose] [hateful]',
  'I disagree: the numbers in the post are from last spring, not from this one [oppose] [yes]',
  'Thanks for the update.',
  '🔥🔥🔥',
];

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
        ...counts(i),
      };
    });
  },
  listModels: async () => ({ chat: ['invented/reader', 'invented/reconciler', 'invented/writer', 'invented/second'].map((id) => ({ id, name: id, contextLength: 100000, promptPrice: 0.1, completionPrice: 0.4, description: '' })), decisions: [{ id: 'invented/jev', name: 'Invented', contextLength: 0, promptPrice: 0.1, completionPrice: 0, description: '' }] }),
  decide: async ({ state, questions }: { state: any; questions: Record<string, any> }) => {
    clock += 2000;
    if (state.comments) {
      const textOf = new Map<string, string>(state.comments.map((c: { id: string; text: string }) => [c.id, c.text]));
      const said = Object.entries(questions).map(([name, asked]) => {
        const [question, id] = name.split('_') as [string, string];
        const text = textOf.get(id)!;
        if (question.startsWith('own')) {
          if (asked.type === 'noul') return [name, { type: 'noul', noul: text.includes('[yes]') ? 0.8 : 0.1 }];
          return [name, { type: 'choice', choice: text.includes('[yes]') ? Object.keys(asked.criteria)[0] : 'none', confidence: 0.7 }];
        }
        if (question === 'hostile') return [name, { type: 'noul', noul: text.includes('[hateful]') ? 0.9 : 0.04 }];
        const choice = (['support', 'oppose'] as const).find((s) => text.includes(`[${s}]`)) ?? 'unrelated';
        return [name, { type: 'choice', choice, confidence: 0.7, probabilities: { [choice]: 0.7 } }];
      });
      return { model: 'invented/jev', usage, answers: Object.fromEntries(said) };
    }
    if (state.post_question) {
      // The scope check: a clear yes, a clear no, and posts it isn't sure of, which the second model reads.
      const sure = (text: string) => (/tide|water|crab|отлив|مد|marea|جزر/.test(text) ? 0.92 : /beach|море|берег|الشاطئ|orilla|ساحل|sea/.test(text) ? 0.4 : 0.04);
      return { model: 'invented/jev', usage, answers: Object.fromEntries(state.posts.map((p: { id: string; text: string }) => [`help_${p.id}`, { type: 'noul', noul: sure(p.text) }])) };
    }
    if (failing.jev && state.posts.some((p: { text: string }) => p.text === P[failing.jev!]!.text)) throw new Error('An invented fault.');
    const answers: Record<string, unknown> = {};
    for (const name of Object.keys(questions)) {
      const [what, id] = name.split('_') as [string, string];
      const text = state.posts.find((p: { id: string; text: string }) => p.id === id)!.text;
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
    if (opts.system?.startsWith('You suggest search words')) return { model: opts.model, usage, text: JSON.stringify({ words: ['shore', 'берег', 'الشاطئ', 'crab'] }) };
    if (opts.model === 'invented/second') {
      const asked = JSON.parse(opts.user) as { id: string; text: string }[];
      return { model: opts.model, usage, text: JSON.stringify(Object.fromEntries(asked.map((p) => [p.id, !p.text.includes('football')]))) };
    }
    if (opts.model === 'invented/reconciler') {
      const text = JSON.stringify({ sections: [{ title: 'What was said', statements: [{ text: 'The water drew back far.', findings: [1, 2] }] }] });
      return { model: opts.model, usage, text };
    }
    if (opts.model === 'invented/reader') {
      const req = JSON.parse(opts.user.split('\n\nYour previous answer')[0]!) as { question?: string; posts: { post: number; text: string }[] };
      if (req.question !== undefined) {
        const findings = (req.posts as { post: number; text: string; comments?: { comment: number; text: string; context?: boolean }[] }[]).flatMap((p) => {
          const comment = p.comments?.find((c) => !c.context);
          return [
            { post: p.post, quote: p.text.slice(0, 24).trimEnd(), translation: 'Invented translation.', values: { Topic: 'shore' } },
            ...(comment ? [{ post: p.post, comment: comment.comment, quote: comment.text.slice(0, 24).trimEnd(), translation: 'Invented translation of a comment.', values: { Topic: 'talk' } }] : []),
          ];
        });
        return { model: opts.model, usage, text: JSON.stringify({ findings }) };
      }
      const items = req.posts.map((p, i) => ({ post: p.post, gist: `Invented gist ${i}: the tide was low.`, topic: 'shore life', importance: 1 + (i % 5) }));
      return { model: opts.model, usage, text: JSON.stringify({ items }) };
    }
    const text = JSON.stringify({
      title: 'Low tide, full pools',
      subtitle: 'What the invented channels saw',
      summary: 'Anemones, limpets and a mussel colony showed up as the water drew back.',
      themes: ['tides', 'shore life'],
      sections: [{ id: 'what_happened', heading: 'What happened', blocks: [{ type: 'paragraph', text: 'An anemone ledge was **uncovered**.' }] }],
      notable: [],
    });
    return { model: opts.model, usage, text };
  },
};

// The Telegram and model modules are replaced by ones that call the invented ones above.
const fake = (names: string[]) => names.map((n) => `export const ${n} = (...a) => globalThis.fake.${n}(...a);`).join('\n');
const FAKES: Record<string, string> = {
  'telegram.ts': fake(['status', 'resolveChannel', 'describeChannel', 'similarChannels', 'fetchPosts']),
  'llm.ts': fake(['decide', 'chat', 'listModels']),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('real:')) return nextResolve(specifier.slice(5), context);
    const found = nextResolve(specifier, context);
    const name = Object.keys(FAKES).find((n) => found.url.endsWith(`/src/server/${n}`));
    // The comments go to the invented Telegram of the tests, which stands where the library's connection stands.
    if (!name || context.parentURL?.startsWith('fake:') || context.parentURL?.endsWith('/comments/mtproto.ts')) return found;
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-frozen-080-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
process.env.DOTENV_CONFIG_PATH = path.join(tmp, 'no.env');
// No model is called: the key only has to be there.
process.env.OPENROUTER_API_KEY = 'sk-or-invented-for-the-fixture';
// 0.8.0's own config file: only the paths, the model names, the size of Jev's requests and the
// filter stage differ. The prefilter and the thresholds are its own.
let config = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
for (const [from, to] of [
  ['./data/digestgram.sqlite', path.join(tmp, 'db.sqlite')],
  ['./data/telegram.session', path.join(tmp, 'telegram.session')],
  ['typesafe/jev-1.16', 'invented/jev'],
  ['plannerModel: minimax/minimax-m4', 'plannerModel: invented/planner'],
  ['filterModel: minimax/minimax-m3.1-flash', 'filterModel: invented/filter'],
  ['writerModel: minimax/minimax-m4', 'writerModel: invented/writer'],
  ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 8'],
  ["readerModel: ''", 'readerModel: invented/reader'],
  ["reconcilerModel: ''", 'reconcilerModel: invented/reconciler'],
  ['readerModel: deepseek/deepseek-v4.1-flash-1214', 'readerModel: invented/second'],
] as const) {
  if (!config.includes(from)) throw new Error(`The config file has no "${from}".`);
  config = config.replace(from, to);
}
fs.writeFileSync(process.env.CONFIG_PATH, config);

const db = await import('../src/server/db.js');
const { createFakeTelegram } = await import('../tests/helpers/fake-comments-telegram.js');
const { logInToFake } = await import('../tests/helpers/fakeLogin.js');
const { seedSelection } = await import('../tests/helpers/commentedSelection.js');
const telegram = createFakeTelegram();
telegram.install();
await logInToFake();
const { buildApp } = await import('../src/server/api.js');
const { getConfig } = await import('../src/server/config.js');
const app = buildApp();

const at = (iso: string) => void (clock = RealDate.parse(iso));
const settings = { depth: 2, lookbackHours: 168, postsPerChannel: 100, maxChannelsTotal: 40, maxSimilarPerChannel: 10, language: 'en' };

function project(name: string, topicStatement: string, seeds: string[], more: object = {}): Id {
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
    settings: { ...settings, ...more },
  }).id;
}

async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object): Promise<any> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 300) throw new Error(`${method} ${url}: ${res.statusCode} ${res.payload}`);
  return res.json();
}

/** Starts a job and waits for its end. */
async function job(when: string, url: string, body: object): Promise<{ runId: Id }> {
  at(when);
  const started = await call('POST', url, body);
  while (db.getRun(started.runId)!.status === 'running') await new Promise((r) => setTimeout(r, 20));
  const run = db.getRun(started.runId)!;
  if (run.status !== 'done') throw new Error(`${url}: ${run.status} ${run.error}`);
  return started;
}

// The older data first, without a check beside each question.
await call('POST', '/api/scope-check/settings', { automatic: false });
at('2026-12-02T08:00:00Z');
const pools = project('Rock pools', 'Life in rock pools at low tide', ['pool_watch']);
const walked = await job('2026-12-03T09:00:00Z', `/api/projects/${pools}/runs`, {});
const selectionId = db.getRun(walked.runId)!.selectionId!;
const columns = [{ name: 'Topic', description: 'what it is about', type: 'text' }];
const first = await job('2026-12-04T09:00:00Z', `/api/selections/${selectionId}/analyses`, { question: 'What did the water uncover?', columns });
const second = await job('2026-12-04T10:00:00Z', `/api/selections/${selectionId}/analyses`, { question: 'Who counts the animals?' });
at('2026-12-04T11:00:00Z');
await call('POST', `/api/analyses/${db.getRun(first.runId)!.analysisId!}/findings/exclude`, { numbers: [3], reason: 'Invented reason.' });
const tried = await job('2026-12-05T09:00:00Z', `/api/selections/${selectionId}/trials`, { question: 'Which pools are named?', columns, draw: 1 });
const digest = await job('2026-12-06T09:00:00Z', `/api/selections/${selectionId}/digests`, {});
at('2026-12-07T09:00:00Z');
await call('PATCH', `/api/collections/${db.getRun(walked.runId)!.collectionId!}`, { name: 'The first walk' });
await call('PATCH', `/api/selections/${selectionId}`, { name: 'The shore in December' });
await call('POST', '/api/prompts', { name: 'What was uncovered', fromAnalysis: db.getRun(first.runId)!.analysisId! });
at('2026-12-07T10:00:00Z');
await call('POST', `/api/analyses/${db.getRun(first.runId)!.analysisId!}/selection`, { ids: [1, 2], name: 'Two findings' });
const followUp = await job('2026-12-07T11:00:00Z', `/api/selections/${selectionId}/analyses`, {
  question: 'How far did the water draw back?',
  only: { kind: 'analysis', id: db.getRun(first.runId)!.analysisId! },
});
failing.jev = 'en1';
const incomplete = await job('2026-12-08T09:00:00Z', `/api/selections/${selectionId}/selections`, {
  criteria: { topicStatement: 'Life in rock pools at low tide', coverage: ['Tides'], filterRules: [] },
});

at('2026-12-09T09:00:00Z');
const thread = (from: number, size: number) => ({
  thread: { size, comments: Array.from({ length: size }, (_, i) => ({ text: SAID[(from + i) % SAID.length]!, sender: 'person' as const, who: (from + i) % 5, ...(i === 2 ? { sender: 'channel' as const } : {}) })) },
  comments: size,
});
const talk = await seedSelection(
  telegram,
  [
    {
      username: 'harbour_talk',
      tgId: '4001',
      posts: [
        { msgId: 1, text: P.en1!.text, ...thread(0, 8) },
        { msgId: 2, text: P.fa1!.text, ...thread(2, 5) },
        { msgId: 3, text: P.ru1!.text, ...thread(4, 3) },
        { msgId: 4, text: P.ar1!.text, comments: 0 },
        { msgId: 5, text: P.en6!.text, comments: 'none', kept: false },
      ],
    },
  ],
  'Harbour talk',
);
const questionsOfMine = [
  { kind: 'yesno', words: 'Does the comment give a number?' },
  { kind: 'choice', words: 'What does the comment do?', options: ['agrees', 'argues'] },
];
const fetched = await job('2026-12-09T10:00:00Z', `/api/selections/${talk.selectionId}/comments`, { questions: questionsOfMine });
const setId = db.getDb().prepare('SELECT comment_set_id AS id FROM runs WHERE id = ?').get(fetched.runId)!.id as Id;
const newest = await job('2026-12-09T11:00:00Z', `/api/selections/${talk.selectionId}/comments`, { choose: 'newest', perPost: 3 });
await job('2026-12-09T12:00:00Z', `/api/comments/${setId}/questions`, { kind: 'yesno', words: 'Is the harbour named?' });
const withComments = await job('2026-12-10T09:00:00Z', `/api/selections/${talk.selectionId}/analyses`, {
  question: 'What do people say about the low tide?',
  columns,
  comments: { set: setId },
});
at('2026-12-10T10:00:00Z');
await call('POST', `/api/analyses/${db.getRun(withComments.runId)!.analysisId!}/findings/exclude`, { numbers: [2], reason: 'Invented reason.' });
const onlyCommented = await job('2026-12-10T11:00:00Z', `/api/selections/${talk.selectionId}/analyses`, { question: 'Who disagrees?', comments: { set: setId, onlyPosts: true } });
const triedComments = await job('2026-12-11T09:00:00Z', `/api/selections/${talk.selectionId}/trials`, { question: 'Which pools are named?', columns, draw: 1, comments: { set: setId } });

delete failing.jev;
await call('POST', '/api/scope-check/settings', { automatic: null });
at('2026-12-12T08:00:00Z');
const lights = project('Shore walks', 'What walkers see on the shore', ['pool_watch', 'tide_notes'], { scopeCheck: { tooLittle: 4, words: ['ledge'] } });
const walkedAgain = await job('2026-12-13T09:00:00Z', `/api/projects/${lights}/runs`, {});
const shoreId = db.getRun(walkedAgain.runId)!.selectionId!;
/** Waits for a check, which is a run of its own, and returns it. */
async function checkOf(checkId: Id): Promise<{ id: Id; status: string; toJudge?: { postId: number }[] }> {
  for (;;) {
    const { check } = await call('GET', `/api/scope-checks/${checkId}`);
    if (check.status === 'done') return check;
    if (check.status !== 'running') throw new Error(`The check ended: ${check.status}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const checkedBeside = await job('2026-12-14T09:00:00Z', `/api/selections/${shoreId}/analyses`, { question: 'What do walkers see at low tide?', columns });
const beside = db.getDb().prepare('SELECT check_id AS id FROM checks_of_runs WHERE run_id = ?');
while (!beside.get(checkedBeside.runId)?.id) await new Promise((r) => setTimeout(r, 20));
await checkOf(beside.get(checkedBeside.runId)!.id as Id);
at('2026-12-14T11:00:00Z');
const own = await call('POST', `/api/selections/${shoreId}/scope-checks`, { question: 'Who walks along the shore?', postQuestion: 'Does the post say that somebody was on the shore?', words: ['walk', 'пляж'] });
const judged = await checkOf(own.checkId);
at('2026-12-14T12:00:00Z');
for (const [i, matters] of [true, false].entries()) await call('POST', `/api/scope-checks/${judged.id}/posts/${judged.toJudge![i]!.postId}/answer`, { matters });
const madeFor = await job('2026-12-14T13:00:00Z', `/api/selections/${shoreId}/selections`, { relevanceThreshold: 0.2, minSignal: 0.1, name: 'A wider shore', madeFor: { checkId: judged.id } });
const checkedDigest = await job('2026-12-15T09:00:00Z', `/api/selections/${shoreId}/digests`, {});
at('2026-12-15T10:00:00Z');
const digestId = db.getDb().prepare('SELECT id FROM digests WHERE run_id = ?').get(checkedDigest.runId)!.id as Id;
const ofDigest = await call('POST', `/api/digests/${digestId}/scope-check`);
await checkOf(ofDigest.checkId);
await app.close();

const source = db.getDb();
console.table(
  source
    .prepare(
      `SELECT c.about, c.status, c.auto, c.selected_size, c.left_out_size, c.result_json IS NOT NULL AS result, c.search_json IS NOT NULL AS search,
         (SELECT count(*) FROM scope_check_posts p WHERE p.check_id = c.id) AS posts, (SELECT count(reader) FROM scope_check_posts p WHERE p.check_id = c.id) AS read,
         (SELECT count(judged) FROM scope_check_posts p WHERE p.check_id = c.id) AS judged
       FROM scope_checks c ORDER BY c.created_at`,
    )
    .all()
    .map((r) => ({ ...r })),
);
console.table(
  [walked, first, second, tried, digest, followUp, incomplete, fetched, newest, withComments, onlyCommented, triedComments, walkedAgain, checkedBeside, madeFor, checkedDigest].map(({ runId }) => {
    const row = source
      .prepare(
        `SELECT r.kind, r.status, c.status AS collection, s.status AS selection,
           (SELECT group_concat(status) FROM analyses WHERE selection_id = s.id) AS analyses,
           (SELECT count(*) FROM selection_posts v WHERE v.selection_id = s.id AND v.prefilter = 'keep' AND json_extract(v.jev_json, '$.keep')) AS kept
         FROM runs r LEFT JOIN collections c ON c.id = r.collection_id LEFT JOIN selections s ON s.id = r.selection_id WHERE r.id = ?`,
      )
      .get(runId);
    return { ...row };
  }),
);

// ------------------------------------------------------------------ dump

const schema = source
  .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
  .all() as { type: string; name: string; sql: string }[];
const out: string[] = [
  '-- Made by scripts/make-frozen-db-0.8.0.ts with the code of v0.8.0. Invented data only. Frozen.',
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
const file = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.8.0.sql');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `${out.join('\n')}\n`);
source.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${file}: ${out.length} lines`);
process.exit(0);
