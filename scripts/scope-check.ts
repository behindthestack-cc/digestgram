/**
 * Does the scope check tell the truth? (#151) The check's samples are compared with asking the same
 * two models about every post, and the check is replayed from those answers many times.
 *
 * Steps, each started on its own: plan, words, jev, read, criteria, blind, score, replay, report.
 * words, jev, read and criteria make live OpenRouter calls; --estimate prints what they would cost.
 * Everything paid is in <out>/store.jsonl and never paid twice; --max-usd limits all of it together.
 * The database named in the plan is opened read-only: name a converted COPY. --out holds texts
 * (blind/) and ids: keep it out of the repository.
 * Usage: npx tsx scripts/scope-check.ts <step> --plan <plan.json> --out <folder> [--question 2] [--max-usd 0.1]
 */
import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as db from '../src/server/db.js';
import { getConfig } from '../src/server/config.js';
import { readerQuestion } from '../src/server/scopeCheck/question.js';
import { CHECK_LIMIT_USD } from '../src/shared/scopeCheck.js';
import { askJev, askReading, askWords, jevPlan, prices as askPrices, readPlan, storedPrices, storedWords, wordsPlan } from './scopeMeasure/asking.js';
import { blindIds, parseVerdicts, scoreBlind, writeBlind, type KeyEntry } from './scopeMeasure/blind.js';
import { compare, criteriaCheck, judgedVerdicts } from './scopeMeasure/criteria.js';
import { openInputs } from './scopeMeasure/inputs.js';
import { report, RULES } from './scopeMeasure/report.js';
import { merged, runReplay, type ReplayReport } from './scopeMeasure/run.js';
import { importFirst } from './scopeMeasure/first.js';
import { openStore, RESERVE } from './scopeMeasure/store.js';
import { toRead } from './scopeMeasure/world.js';

const HELP = `Usage: npx tsx scripts/scope-check.ts <plan|words|jev|read|criteria|blind|score|replay|report> --plan <plan.json> --out <folder>

  --question 1|2     for words, jev and read (default 1)
  --max-usd <n>      limit for everything paid, earlier starts included (default 0.10)
  --estimate         print what the step would cost and stop
  --seeds <n>        replays of each selection (default 500)
  --jobs <n>         processes that share the replays (default 3)
  --report-file <p>  where "report" writes (default docs/research/scope-check.md)
  --after-148        "criteria" runs only with this, once #148 is merged
`;

const text = { type: 'string' } as const;
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { plan: text, out: text, question: text, 'max-usd': text, seeds: text, 'report-file': text, estimate: { type: 'boolean' }, 'after-148': { type: 'boolean' }, part: text, jobs: text, help: { type: 'boolean' } },
});
const step = positionals[0];
const maxUsd = Number(values['max-usd'] ?? 0.1);
const seeds = Number(values.seeds ?? 500);
const q = values.question === '2' ? 'q2' : 'q1';
const STEPS = ['plan', 'words', 'jev', 'read', 'criteria', 'blind', 'score', 'replay', 'report'];
if (values.help || !step || !STEPS.includes(step) || !values.plan || !values.out || !(maxUsd > 0) || !(seeds > 0)) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}

const inputs = openInputs(values.plan);
const out = (name: string) => path.join(values.out!, name);
fs.mkdirSync(values.out, { recursive: true });
const store = openStore(out('store.jsonl'));
importFirst(store, inputs);
const log = (line: string) => console.error(line);
const seed = inputs.plan.question.seed;
const main = inputs.plan.selections[0]!.label;

const one = q === 'q1';
const past = one ? inputs.past : inputs.small.past;
const postQuestion = one ? inputs.postQuestion : inputs.postQuestion2;
const collectionId = one ? inputs.collectionId : inputs.small.collectionId;
const probabilities = () => new Map([...store.answers('jev', q)].flatMap(([id, v]) => (typeof v === 'number' && past.has(id) ? [[id, v] as const] : [])));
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

/** The posts the second model reads for this question, fixed at the first look so that a stop doesn't draw anew. */
function readingList(): number[] {
  const had = store.lines().find((l) => l.t === 'note' && l.step === 'plan-read' && l.q === q)?.ids as number[] | undefined;
  if (had) return had;
  if (unasked().length) throw new Error(`Jev hasn't answered ${unasked().length} posts yet: run "jev" first.`);
  const known = probabilities();
  const ids = toRead(known, store.answers('read', q), one ? blindIds(known, seed) : [], seed, one ? 60 : 40);
  if (!values.estimate) store.add({ t: 'note', step: 'plan-read', q, ids });
  return ids;
}

const finished = (got: { asked: number; failed: number; stopped: boolean }) => {
  console.log(`Asked about ${got.asked} posts, ${got.failed} requests without an answer${got.stopped ? ', stopped before the limit' : ''}; ${paid()}.`);
  if (got.failed || got.stopped) process.exitCode = 1;
};

const answered = () => {
  const p = storedPrices(store)!;
  const paidJev = store.lines().filter((l) => l.t === 'done' && l.step === 'jev' && (l.usd ?? 0) > 0);
  const n = paidJev.reduce((sum, l) => sum + l.answers!.length, 0);
  // The first real try paid 0.012861 USD for 1,500 posts.
  const jevUsdPerPost = n ? paidJev.reduce((sum, l) => sum + l.usd!, 0) / n : 0.012861 / 1500;
  const of = (of: 'q1' | 'q2', posts: typeof past) => ({
    probabilities: new Map([...store.answers('jev', of)].flatMap(([id, v]) => (typeof v === 'number' && posts.has(id) ? [[id, v] as const] : []))),
    verdicts: verdicts(of),
    words: storedWords(store, of) ?? [],
    jevUsdPerPost,
    wordsUsd: store.lines().find((l) => l.t === 'done' && l.step === 'words' && l.q === of)?.usd ?? 0,
  });
  return { p, q1: of('q1', inputs.past), q2: of('q2', inputs.small.past) };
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
      ids = check.choose(Math.min(CHECK_LIMIT_USD, maxUsd - store.spent()) / 1, price);
      if (!values.estimate) store.add({ t: 'note', step: 'plan-read', q: 'criteria', ids });
    }
    const plan = readPlan(store, 'criteria', ids, check.byId, check.words, price);
    console.log(`${plan.ids.length} posts for the second model, in ${plan.batches} requests.`);
    if (plan.ids.length && go(plan.usd)) finished(await askReading(store, 'criteria', plan.ids, check.byId, check.question, check.words, price, maxUsd, log));
  }
} else if (step === 'blind') {
  complete();
  const known = answered().q1.probabilities;
  const ids = blindIds(known, seed);
  const missing = ids.filter((id) => !verdicts('q1').has(id)).length;
  if (missing) throw new Error(`The second model hasn't read ${missing} of the blind posts: run "read" first.`);
  writeBlind(out('blind'), ids, inputs.past, known, verdicts('q1'));
  console.log(`${ids.length} posts in ${out('blind/posts.txt')}; fill in ${out('blind/verdicts.txt')} (yes, no or unsure) before opening key.json.`);
} else if (step === 'score') {
  const key = JSON.parse(fs.readFileSync(out('blind/key.json'), 'utf8')) as KeyEntry[];
  const score = scoreBlind(key, parseVerdicts(fs.readFileSync(out('blind/verdicts.txt'), 'utf8')), answered().q1.probabilities);
  fs.writeFileSync(out('blind/score.json'), JSON.stringify(score, null, 1));
  console.log(JSON.stringify(score, null, 1));
  if (score.missing) console.log(`${score.missing} posts have no verdict yet.`);
} else if (step === 'replay') {
  complete();
  const a = answered();
  if (values.part) {
    const [part, of] = values.part.split('/').map(Number);
    fs.writeFileSync(out(`replay.${part}.json`), JSON.stringify(runReplay(inputs, a.q1, a.q2, a.p, { seeds, main, log }, part, of)));
  } else {
    // The replays are many and independent: several processes of this script share them.
    const jobs = Math.max(1, Number(values.jobs ?? 3));
    await Promise.all(
      Array.from({ length: jobs }, (_, i) =>
        new Promise<void>((resolve, reject) => {
          const args = [...process.execArgv, process.argv[1]!, ...process.argv.slice(2), '--part', `${i}/${jobs}`];
          spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`A part of the replay ended with code ${code}.`))));
        }),
      ),
    );
    const parts = Array.from({ length: jobs }, (_, i) => JSON.parse(fs.readFileSync(out(`replay.${i}.json`), 'utf8')));
    fs.writeFileSync(out('replay.json'), JSON.stringify(merged(parts, seeds), null, 1));
    parts.forEach((_, i) => fs.rmSync(out(`replay.${i}.json`)));
    console.log(`Replayed; ${out('replay.json')}`);
  }
} else {
  const a = answered();
  const replay = JSON.parse(fs.readFileSync(out('replay.json'), 'utf8')) as ReplayReport;
  const score = fs.existsSync(out('blind/score.json')) ? JSON.parse(fs.readFileSync(out('blind/score.json'), 'utf8')) : null;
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
    made: !/openrouter\.ai/.test(getConfig().llm.baseUrl),
    lines: store.lines().filter((l) => l.q !== 'first'),
    prices: a.p,
    probabilities: a.q1.probabilities,
    verdicts: a.q1.verdicts,
    blind: score,
    criteria,
  });
  const file = values['report-file'] ?? 'docs/research/scope-check.md';
  fs.writeFileSync(file, `${markdown}\n`);
  console.log(`${file} written from the stored answers.`);
}

