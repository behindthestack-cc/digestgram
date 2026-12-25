/**
 * Does the scope check tell the truth? (#151) The check's samples are compared with asking the same
 * two models about every post, and the check is replayed from those answers many times.
 *
 * Steps, each started on its own: plan, words, jev, read, criteria, blind, score, replay, recount, report.
 * words, jev, read and criteria make live OpenRouter calls; --estimate prints what they would cost.
 * Everything paid is in <out>/store.jsonl and never paid twice; --max-usd limits all of it together.
 * The database named in the plan is opened read-only: name a converted COPY. --out holds texts
 * (blind/) and ids: keep it out of the repository.
 * Usage: npx tsx scripts/scope-check.ts <step> --plan <plan.json> --out <folder> [--question 2] [--max-usd 0.115]
 */
import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as db from '../src/server/db.js';
import { getConfig } from '../src/server/config.js';
import { readerQuestion } from '../src/server/scopeCheck/question.js';
import { readerSettings } from '../src/server/scopeCheck/reading.js';
import { CHECK_LIMIT_USD } from '../src/shared/scopeCheck.js';
import { askJev, askReading, askWords, jevPlan, prices as askPrices, readPlan, storedPrices, storedWords, wordsPlan } from './scopeMeasure/asking.js';
import { handOfBand, parseVerdicts, pickLow, questionWords, scoreBlind, unjudged, writeBlind, writeBlindLow, type BlindScore, type Hand, type KeyEntry, type LowList } from './scopeMeasure/blind.js';
import { compare, criteriaCheck, judgedVerdicts } from './scopeMeasure/criteria.js';
import { openInputs, searchPosts } from './scopeMeasure/inputs.js';
import { report, RULES } from './scopeMeasure/report.js';
import { reread, type Line } from './scopeMeasure/checks.js';
import { merged, runReplay, type ReplayReport } from './scopeMeasure/run.js';
import { importFirst } from './scopeMeasure/first.js';
import { holdStore, openStore, RESERVE } from './scopeMeasure/store.js';
import { blindDraw, LOW, lowDraw, moreUnder, toRead } from './scopeMeasure/world.js';

const HELP = `Usage: npx tsx scripts/scope-check.ts <plan|words|jev|read|criteria|blind|score|replay|recount|report> --plan <plan.json> --out <folder>

  --question 1|2     for words, jev and read (default 1)
  --max-usd <n>      limit for everything paid, earlier starts included (default 0.115)
  --more-low         "read" 100 further posts under 0.05, when the draw or your list of them asks for it
  --estimate         print what the step would cost and stop
  --seeds <n>        replays of each selection (default 500)
  --first-seed <n>   the seed of the first replay (default 1); from another one the files are named ".from<n>"
  --jobs <n>         processes that share the replays (default 3)
                     "recount" estimates the checks in <out>/replay-seeds.*.jsonl anew and says whether the tables stay
  --report-file <p>  where "report" writes (default docs/research/scope-check.md)
  --after-148        "criteria" runs only with this, once #148 is merged
`;

const text = { type: 'string' } as const;
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { plan: text, out: text, question: text, 'max-usd': text, seeds: text, 'first-seed': text, 'report-file': text, estimate: { type: 'boolean' }, 'after-148': { type: 'boolean' }, 'more-low': { type: 'boolean' }, part: text, jobs: text, help: { type: 'boolean' } },
});
const step = positionals[0];
const maxUsd = Number(values['max-usd'] ?? 0.115);
const seeds = Number(values.seeds ?? 500);
const firstSeed = Number(values['first-seed'] ?? 1);
/** Replays from another first seed keep their own files. */
const fromSeed = firstSeed === 1 ? '' : `.from${firstSeed}`;
const q = values.question === '2' ? 'q2' : 'q1';
const STEPS = ['plan', 'words', 'jev', 'read', 'criteria', 'blind', 'score', 'replay', 'recount', 'report'];
if (values.help || !step || !STEPS.includes(step) || !values.plan || !values.out || !(maxUsd > 0) || !(seeds > 0) || !(firstSeed > 0)) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}

const inputs = openInputs(values.plan);
const out = (name: string) => path.join(values.out!, name);
fs.mkdirSync(values.out, { recursive: true });
if (['words', 'jev', 'read', 'criteria'].includes(step) && !values.estimate) holdStore(out('store.jsonl'));
const store = openStore(out('store.jsonl'));
importFirst(store, inputs);
const log = (line: string) => console.error(line);
const seed = inputs.plan.question.seed;
const main = inputs.plan.selections[0]!.label;

const one = q === 'q1';
const past = one ? inputs.past : inputs.small.past;
const postQuestion = one ? inputs.postQuestion : inputs.postQuestion2;
const collectionId = one ? inputs.collectionId : inputs.small.collectionId;
const answeredProbabilities = (of: 'q1' | 'q2', posts = of === 'q1' ? inputs.past : inputs.small.past) => new Map([...store.answers('jev', of)].flatMap(([id, v]) => (typeof v === 'number' && posts.has(id) ? [[id, v] as const] : [])));
const probabilities = () => answeredProbabilities(q);
const verdicts = (of: string = q) => new Map([...store.answers('read', of)].map(([id, v]) => [id, v as boolean]));
const without = (of: string, posts: typeof past) => {
  const had = store.answers('jev', of);
  return [...posts.keys()].filter((id) => !had.has(id));
};
const unasked = () => without(q, past);

const paid = () => `paid so far $${store.spent().toFixed(4)} of $${maxUsd}`;
/** Whether the step goes on: not for an estimate, and not when the whole of it wouldn't fit. */
function go(usd: number): boolean {
  console.log(`Estimate: about $${usd.toFixed(4)} (kept free for it: $${(RESERVE * usd).toFixed(4)}); ${paid()}.`);
  if (values.estimate) return false;
  if (store.spent() + usd > maxUsd) throw new Error('That would go over the limit.');
  return true;
}

const planned = (of: string, more = false) => store.lines().find((l) => l.t === 'note' && l.step === 'plan-read' && l.q === of && !l.more === !more);

/** The posts the second model reads for this question, fixed at the first look so that a stop doesn't draw anew. */
function readingList(): number[] {
  const had = planned(q)?.ids as number[] | undefined;
  if (had) return had;
  if (unasked().length) throw new Error(`Jev hasn't answered ${unasked().length} posts yet: run "jev" first.`);
  const known = probabilities();
  const list = toRead(known, store.answers('read', q), one ? blindDraw(known, seed) : [], seed, one ? 60 : 40);
  if (!values.estimate) store.add({ t: 'note', step: 'plan-read', q, ...list });
  return list.ids;
}

/**
 * The posts under 0.05 that were drawn at random: the planned draws with their blind posts, and for the
 * first question what the first try read there, which it drew at random within each group of the selection of 2,073.
 */
const randomOf = (of: 'q1' | 'q2') =>
  new Set([
    ...store.lines().flatMap((l) => (l.t === 'note' && l.step === 'plan-read' && l.q === of ? (l.random as number[]) : [])),
    ...(of === 'q1' ? (store.lines().find((l) => l.id === 'first-read')!.answers ?? []).map((a) => a.id) : []),
  ]);

const firstKept = new Set(inputs.selections[0]!.posts.filter((p) => p.jev?.keep === true).map((p) => p.postId));
const groupOf = (of: 'q1' | 'q2') => (id: number) => (of === 'q2' ? 'all' : firstKept.has(id) ? 'selected' : 'left out');

/** The stored checks of the replays from this first seed. */
function checkFiles(): string[] {
  const name = new RegExp(`^replay-seeds${fromSeed.replace('.', '\\.')}\\.\\d+\\.jsonl$`);
  return fs.readdirSync(values.out!).filter((file) => name.test(file)).sort();
}

/** A person's list, with the numbers that still have no verdict; null before the step "blind". */
function filledIn<K>(folder: string, entriesOf: (key: K) => { number: number }[]) {
  const [key, text] = ['key.json', 'verdicts.txt'].map((f) => out(path.join(folder, f))) as [string, string];
  if (!fs.existsSync(key) || !fs.existsSync(text)) return null;
  const list = JSON.parse(fs.readFileSync(key, 'utf8')) as K;
  const verdicts = parseVerdicts(fs.readFileSync(text, 'utf8'));
  return { list, verdicts, open: unjudged(entriesOf(list), verdicts) };
}
const blind = () => filledIn<KeyEntry[]>('blind', (key) => key);
const blindLow = () => filledIn<LowList>('blind-low', (list) => list.entries);

/** The person's matches under 0.05; null until both lists are judged. */
function handed(): Hand | null {
  const [of, low] = [blind(), blindLow()];
  return of && low && of.open.length + low.open.length === 0 ? handOfBand(low.list, low.verdicts, of.list, of.verdicts) : null;
}

function judged(): Hand {
  const hand = handed();
  if (hand) return hand;
  const open = (list: { open: number[] } | null) => (list ? list.open.join(', ') || 'none' : 'all');
  throw new Error(`Judge both lists first. Without a verdict that can be read: ${open(blind())} in blind/verdicts.txt, ${open(blindLow())} in blind-low/verdicts.txt.`);
}

/** The blind list against both models; null while none of it is judged. */
function blindScore(): BlindScore | null {
  const of = blind();
  return of && of.verdicts.size > 0 ? scoreBlind(of.list, of.verdicts, answeredProbabilities('q1')) : null;
}

const drawUnderLow = () => lowDraw(answeredProbabilities('q1'), verdicts('q1'), randomOf('q1'), groupOf('q1'));
/** The rule of STEPS-151.md for the band under 0.05: a "yes" of the second model, or more than 2 of the person. */
const asksForMore = (hand: Hand | null) => (hand !== null && hand.matches.length > 2) || drawUnderLow().some((g) => g.yes > 0);

/** Every post from 0.05 up is read, so nothing there is guessed. */
function allRead(of: 'q1' | 'q2') {
  const read = store.answers('read', of);
  const missing = [...store.answers('jev', of)].filter(([id, v]) => typeof v === 'number' && v >= LOW && !read.has(id)).length;
  if (missing) throw new Error(`The second model hasn't read ${missing} posts of ${of} from 0.05 up: run "read" first.`);
}

const finished = (got: { asked: number; failed: number; stopped: boolean }) => {
  console.log(`${got.asked} posts answered, ${got.failed} requests that left posts without an answer${got.stopped ? ', stopped before the limit' : ''}; ${paid()}.`);
  if (got.failed || got.stopped) process.exitCode = 1;
};

const answered = () => {
  const p = storedPrices(store)!;
  const paidJev = store.lines().filter((l) => l.t === 'done' && l.step === 'jev' && (l.usd ?? 0) > 0);
  const n = paidJev.reduce((sum, l) => sum + l.answers!.length, 0);
  const jevUsdPerPost = paidJev.reduce((sum, l) => sum + l.usd!, 0) / n;
  const full = readerSettings()?.postsPerRequest;
  const readingUsdPerPost = store.lines().flatMap((l) => (l.t === 'done' && l.step === 'read' && l.posts === full && (l.usd ?? 0) > 0 ? [l.usd! / Number(l.posts)] : []));
  const hand = handed();
  const of = (of: 'q1' | 'q2') => ({
    probabilities: answeredProbabilities(of),
    verdicts: verdicts(of),
    random: randomOf(of),
    groupOf: groupOf(of),
    hand: new Set(of === 'q1' ? (hand?.matches ?? []) : []),
    extra: of === 'q1' && asksForMore(hand),
    words: storedWords(store, of) ?? [],
    jevUsdPerPost,
    readingUsdPerPost,
    wordsUsd: store.lines().find((l) => l.t === 'done' && l.step === 'words' && l.q === of)?.usd ?? 0,
  });
  return { p, q1: of('q1'), q2: of('q2') };
};

const complete = () => {
  for (const [name, posts] of [['q1', inputs.past], ['q2', inputs.small.past]] as const) {
    const missing = without(name, posts).length;
    if (missing) throw new Error(`Jev hasn't answered ${missing} posts of ${name}: the truth isn't known yet.`);
  }
};

if (step === 'plan') {
  console.log(`Posts past the prefilter: ${inputs.past.size} and ${inputs.small.past.size}.`);
  for (const s of inputs.selections) console.log(`Selection "${s.label}": ${s.posts.filter((p) => p.jev?.keep && inputs.past.has(p.postId)).length} selected.`);
  console.log(`Small selection: ${inputs.small.posts.filter((p) => p.jev?.keep).length} selected.`);
  console.log(`Stored: Jev answers ${store.answers('jev', 'q1').size}, readings ${store.answers('read', 'q1').size}; ${paid()}.`);
  console.log(RULES);
} else if (step === 'words') {
  const price = (await askPrices(store)).chat;
  const plan = wordsPlan(past, postQuestion, seed, price);
  if (storedWords(store, q)) console.log(`The words are there already; ${paid()}.`);
  else if (go(plan.usd)) console.log(`${(await askWords(store, q, plan, maxUsd))?.length ?? 'No'} words; ${paid()}.`);
} else if (step === 'jev') {
  const price = (await askPrices(store)).jev;
  const plan = jevPlan(store, q, collectionId, [...past.keys()], past, postQuestion, price);
  console.log(`${plan.ids.length} posts to ask Jev about, in ${plan.batches} requests.`);
  if (plan.ids.length && go(plan.usd)) finished(await askJev(store, q, collectionId, plan, postQuestion, price, maxUsd, log));
} else if (step === 'read' && values['more-low']) {
  complete();
  const hand = judged();
  if (!asksForMore(hand)) console.log(`No "yes" in the draw and ${hand.matches.length} matches by hand: nothing more is read.`);
  else {
    const price = (await askPrices(store)).reader;
    let list = planned('q1', true)?.ids as number[] | undefined;
    if (!list) {
      list = moreUnder(answeredProbabilities('q1'), new Set([...randomOf('q1'), ...store.answers('read', 'q1').keys()]), seed, 100);
      if (!values.estimate) store.add({ t: 'note', step: 'plan-read', q: 'q1', more: true, ids: list, random: list });
    }
    const plan = readPlan(store, 'q1', list, inputs.past, inputs.postQuestion, price);
    console.log(`${plan.ids.length} further posts under 0.05 for the second model, in ${plan.batches} requests.`);
    if (plan.ids.length && go(plan.usd)) finished(await askReading(store, 'q1', plan.ids, inputs.past, readerQuestion(inputs.postQuestion), inputs.postQuestion, price, maxUsd, log));
  }
} else if (step === 'read') {
  const price = (await askPrices(store)).reader;
  const plan = readPlan(store, q, readingList(), past, postQuestion, price);
  console.log(`${plan.ids.length} posts for the second model, in ${plan.batches} requests (${getConfig().scopeCheck.readerModel}).`);
  if (plan.ids.length && go(plan.usd)) finished(await askReading(store, q, plan.ids, past, readerQuestion(postQuestion), postQuestion, price, maxUsd, log));
} else if (step === 'criteria') {
  if (!values['after-148']) {
    console.log('The check of the criteria waits for #148: run it with --after-148 once that is merged.');
  } else {
    const price = (await askPrices(store)).reader;
    const selection = inputs.selections.find((s) => s.label === '1,015')!;
    const base = inputs.plan.selections.find((s) => s.label === '1,015')!.id!;
    const check = criteriaCheck(base, selection.posts, seed);
    let ids = store.lines().find((l) => l.t === 'note' && l.step === 'plan-read' && l.q === 'criteria')?.ids as number[] | undefined;
    if (!ids) {
      ids = check.choose(Math.min(CHECK_LIMIT_USD, maxUsd - store.spent()), price);
      if (!values.estimate) store.add({ t: 'note', step: 'plan-read', q: 'criteria', ids });
    }
    const plan = readPlan(store, 'criteria', ids, check.byId, check.words, price);
    console.log(`${plan.ids.length} posts for the second model, in ${plan.batches} requests.`);
    if (plan.ids.length && go(plan.usd)) finished(await askReading(store, 'criteria', plan.ids, check.byId, check.question, check.words, price, maxUsd, log));
  }
} else if (step === 'blind') {
  complete();
  const known = answeredProbabilities('q1');
  const ids = blindDraw(known, seed);
  const missing = ids.filter((id) => !verdicts('q1').has(id)).length;
  if (missing) throw new Error(`The second model hasn't read ${missing} of the blind posts: run "read" first.`);
  const words = storedWords(store, 'q1');
  if (!words) throw new Error('The search words aren’t there yet: run "words" first.');
  writeBlind(out('blind'), ids, inputs.past, known, verdicts('q1'));
  const band = [...known].filter(([, p]) => p < LOW).map(([id]) => id);
  const list = pickLow(band, searchPosts(inputs, questionWords(inputs.plan.question.question, words)), new Set(ids), seed);
  // A filled-in list stays as it is.
  if (!fs.existsSync(out('blind-low/key.json'))) writeBlindLow(out('blind-low'), list, inputs.past);
  console.log(`${list.entries.length} posts under 0.05 in ${out('blind-low/posts.txt')}; fill in ${out('blind-low/verdicts.txt')}.`);
  console.log(`${ids.length} posts in ${out('blind/posts.txt')}; fill in ${out('blind/verdicts.txt')} (yes, no or unsure) before opening key.json.`);
} else if (step === 'score') {
  console.log(JSON.stringify(blindScore(), null, 1));
  const hand = judged();
  console.log(`Under 0.05 by hand: ${hand.matches.length} match, ${hand.unsure} unsure. ${asksForMore(hand) ? 'Run "read --more-low".' : 'Nothing more to read there.'}`);
} else if (step === 'replay') {
  complete();
  allRead('q1');
  allRead('q2');
  if (asksForMore(judged()) && !planned('q1', true)) throw new Error('The rule for the band under 0.05 asks for 100 more posts: run "read --more-low" first.');
  const a = answered();
  if (values.part) {
    const [part, of] = values.part.split('/').map(Number);
    const checks = out(`replay-seeds${fromSeed}.${part}.jsonl`);
    fs.writeFileSync(checks, '');
    const write = (line: Line) => fs.appendFileSync(checks, `${JSON.stringify(line)}\n`);
    fs.writeFileSync(out(`replay.${part}.json`), JSON.stringify(runReplay(inputs, a.q1, a.q2, a.p, { seeds, firstSeed, main, log, write }, part, of)));
  } else {
    // The replays are many and independent: several processes of this script share them.
    const jobs = Math.max(1, Number(values.jobs ?? 3));
    const children = Array.from({ length: jobs }, (_, i) =>
      spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...process.argv.slice(2), '--part', `${i}/${jobs}`], { stdio: 'inherit' }),
    );
    const ended = children.map(
      (child) => new Promise<void>((resolve, reject) => child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`A part of the replay ended with code ${code}.`))))),
    );
    // One that fails takes the others with it: nothing is left running.
    await Promise.all(ended).catch((err) => {
      children.forEach((child) => child.kill());
      throw err;
    });
    const parts = Array.from({ length: jobs }, (_, i) => JSON.parse(fs.readFileSync(out(`replay.${i}.json`), 'utf8')));
    // Lines of an earlier start with more parts would be counted again.
    for (const file of checkFiles()) if (Number(file.split('.').at(-2)) >= jobs) fs.rmSync(out(file));
    fs.writeFileSync(out(`replay${fromSeed}.json`), JSON.stringify(merged(parts, seeds), null, 1));
    parts.forEach((_, i) => fs.rmSync(out(`replay.${i}.json`)));
    console.log(`Replayed; ${out(`replay${fromSeed}.json`)}`);
  }
} else if (step === 'recount') {
  const stored = JSON.parse(fs.readFileSync(out(`replay${fromSeed}.json`), 'utf8')) as ReplayReport;
  const lines = checkFiles().flatMap((file) => fs.readFileSync(out(file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line));
  const again = reread(stored, lines);
  fs.writeFileSync(out(`replay${fromSeed}.recounted.json`), JSON.stringify(again, null, 1));
  console.log(`${lines.length} checks estimated anew: the tables are ${JSON.stringify(again) === JSON.stringify(stored) ? 'the same as' : 'not the same as'} the stored ones.`);
} else {
  const a = answered();
  const replay = JSON.parse(fs.readFileSync(out(`replay${fromSeed}.json`), 'utf8')) as ReplayReport;
  let criteria = null;
  if (store.answers('read', 'criteria').size) {
    const base = inputs.plan.selections.find((s) => s.label === '1,015')!.id!;
    const check = criteriaCheck(base, inputs.selections.find((s) => s.label === '1,015')!.posts, seed);
    const read = verdicts('criteria');
    const measurement = check.result(read);
    const strong = inputs.plan.judged ? judgedVerdicts(inputs.plan.judged, db.selectionRecord(base)!.projectId) : null;
    criteria = { results: measurement.results, read: read.size, compared: strong && compare(strong, check.rows, check.byId, read) };
  }
  const markdown = report({
    replay,
    main,
    small: inputs.small.label,
    posts: { main: inputs.past.size, small: inputs.small.past.size, refused: inputs.past.size - a.q1.probabilities.size, refusedSmall: inputs.small.past.size - a.q2.probabilities.size },
    made: !/openrouter\.ai/.test(getConfig().llm.baseUrl),
    lines: store.lines(),
    low: { draw: drawUnderLow(), hand: handed(), moreRead: ((planned('q1', true)?.ids as number[] | undefined) ?? []).filter((id) => a.q1.verdicts.has(id)).length },
    prices: a.p,
    probabilities: a.q1.probabilities,
    verdicts: a.q1.verdicts,
    blind: blindScore(),
    criteria,
  });
  const file = values['report-file'] ?? 'docs/research/scope-check.md';
  fs.writeFileSync(file, `${markdown}\n`);
  console.log(`${file} written from the stored answers.`);
}

