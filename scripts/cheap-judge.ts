/**
 * Which cheap model reads the posts Jev is unsure about well enough? (spec #68) The posts and the
 * strong model's verdicts come from the Jev language measurement; cheap models answer Jev's own
 * relevance question about them, several posts per request, and the report compares the two.
 *
 * Makes live OpenRouter calls. The database is opened read-only: point --db at a COPY. --out holds
 * post text and channel names by reference: keep that folder out of the repository.
 * Usage: npx tsx scripts/cheap-judge.ts --db <copy.sqlite> --answers <folder> --out <folder> --model <id>
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as db from '../src/server/db.js';
import { listModels } from '../src/server/llm.js';
import { topicForProject } from '../src/server/filter/brief.js';
import { questionFromBrief, readerPrompt, readPosts, type ReaderPost, type ReaderQuestion, type ReaderSettings } from '../src/server/filter/secondReader.js';
import { onSubscription } from '../src/shared/subscription.js';
import { briefLanguage } from './jevLanguages/judge.js';
import { ledgerRow, ledgerTotal, LEDGER_HEAD, type Answers } from './jevLanguages/measure.js';
import { estimator, weigh, type Estimate } from './jevLanguages/metrics.js';
import { usablePosts, type UsablePost } from './jevLanguages/sample.js';
import { agreement, calledPerRelevant, counts, falseAlarms, isBelow, isUnclear, missed, sameVerdict, shuffled, trialSet, type Read } from './cheapJudge/score.js';

const HELP = `Usage: npx tsx scripts/cheap-judge.ts --db <copy.sqlite> --answers <folder> --out <folder> [options]

  --db <path>       a copy of the database the Jev language measurement ran on (opened read-only)
  --answers <path>  the folder with its <language>-answers.json (and -third-opinion.json)
  --out <path>      where reads.json and costs.md go. Keep it out of the repository.
  --model <id>      the reader to ask
  --effort <level>  none, minimal, low, medium or high (default low)
  --batch <n>       posts per request (default 1)
  --set <name>      trial (60 unclear posts), unclear (all, the default) or below (30 under the range)
  --again <name>    ask a run's posts once more, in another order, to see how stable its answers are
  --report          print the numbers of everything asked so far (of --set) and stop
  --max-usd <n>     limit for everything costs.md lists, this run included (default 0.25)
  --estimate        print what the run would cost and stop
`;

const STRONG = 'google/gemini-3.8-flash (effort low)';
const JEV = 'typesafe/jev-1.16';
const LANGUAGES = ['fa', 'ru'] as const;
const CONCURRENCY = 4;

const text = { type: 'string' } as const;
const { values } = parseArgs({
  options: { db: text, answers: text, out: text, model: text, effort: text, batch: text, set: text, 'max-usd': text, again: text, report: { type: 'boolean' }, estimate: { type: 'boolean' }, help: { type: 'boolean' } },
});
const setName = values.set ?? 'unclear';
const effort = (values.effort ?? 'low') as NonNullable<ReaderSettings['effort']>;
const batch = Number(values.batch ?? 1);
const maxUsd = Number(values['max-usd'] ?? 0.25);
const usable =
  values.db && values.answers && values.out && (values.report || values.model) && ['trial', 'unclear', 'below'].includes(setName) &&
  ['none', 'minimal', 'low', 'medium', 'high'].includes(effort) && Number.isInteger(batch) && batch > 0 && maxUsd > 0;
if (values.help || !usable) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}
db.openDbForScript(path.resolve(values.db!));
fs.mkdirSync(values.out!, { recursive: true });
const out = (name: string) => path.join(values.out!, name);
const readFile = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

/** A run's answers: one per post it asked about, null where none was usable. */
interface Run {
  model: string;
  effort: string;
  batch: number;
  verdicts: Record<string, boolean | null>;
  requests: { posts: number; ms: number; usd: number; inputTokens: number; outputTokens: number; error: string | null }[];
}
const runs = JSON.parse(readFile(out('reads.json')) ?? '{}') as Record<string, Run>;

// ------------------------------------------------------------------ the posts

/** `stored` is the older Jev's relevance score, which the sample was drawn by; `jev` the newer one's. */
type Post = Omit<UsablePost, 'stored'> & Read & { language: string; jev: number; third: boolean | null };

const stored = db.listWalks();
const posts: Post[] = [];
const questions = new Map<string, ReaderQuestion>();
for (const language of LANGUAGES) {
  const answers = JSON.parse(readFile(path.join(values.answers!, `${language}-answers.json`))!) as Answers;
  const third = JSON.parse(readFile(path.join(values.answers!, `${language}-third-opinion.json`)) ?? '{}') as Record<string, boolean>;
  const population = usablePosts(stored, (id) => db.listPosts(db.selectionOfRun(id)), language);
  const judged: Post[] = [];
  for (const post of population) {
    const verdict = answers.judge[STRONG]?.[post.key];
    if (!verdict) continue;
    const brief = topicForProject(db.getProject(post.projectId)!);
    questions.set(post.projectId, questionFromBrief(brief));
    // The newer Jev model, asked with the criteria as the project has them.
    const arm = briefLanguage(brief) === language ? 'own' : 'english';
    const jev = answers.jev[`${JEV} ${arm}`]![post.key]!.relevance;
    judged.push({
      ...post,
      language,
      jev,
      stored: post.stored.relevance,
      third: third[createHash('sha256').update(post.key).digest('hex').slice(0, 8)] ?? null,
      relevant: verdict.relevant && !verdict.excluded,
      unclear: isUnclear([jev, post.stored.relevance]),
      weight: 1,
      arms: {},
      answers: {},
    });
  }
  posts.push(...weigh(judged, population.map((p) => p.stored.relevance)));
}

function setOf(name: string): Post[] {
  return LANGUAGES.flatMap((language) => {
    const some = posts.filter((p) => p.language === language);
    if (name === 'trial') return trialSet(some.filter((p) => p.unclear));
    if (name === 'below') return shuffled(some.filter((p) => isBelow([p.jev, p.stored])), 'below').slice(0, 15);
    return some.filter((p) => p.unclear);
  });
}

// ------------------------------------------------------------------ the report

const percent = (v: number): string => (Number.isNaN(v) ? 'n/a' : `${Math.round(v * 100)}%`);
const range = (e: Estimate): string => `${percent(e.value)} (${Math.round(e.low * 100)}–${Math.round(e.high * 100)}%)`;

function report(name: string): string {
  const chosen = new Set(setOf(name).map((p) => p.key));
  const items: Post[] = posts.map((p) => ({ ...p, answers: Object.fromEntries(Object.entries(runs).map(([id, r]) => [id, r.verdicts[p.key]])) as Read['answers'] }));
  for (const p of items) {
    // Jev alone, as a reader: what the second reading has to beat.
    for (const t of [0.55, 0.25]) p.answers[`Jev alone at ${t}`] = p.jev >= t;
  }
  const ids = [...Object.keys(runs), 'Jev alone at 0.55', 'Jev alone at 0.25'];
  const lines: string[] = [];

  lines.push(`## Cost and time (all requests of each run)`, '', '| Run | Posts asked | USD per post | Seconds per request (median) | Seconds for 60 posts | Unusable | Failed requests |', '|---|---|---|---|---|---|---|');
  for (const [id, run] of Object.entries(runs)) {
    const asked = Object.values(run.verdicts);
    const times = run.requests.map((r) => r.ms).sort((a, b) => a - b);
    const median = times[times.length >> 1] ?? NaN;
    const mean = times.reduce((s, t) => s + t, 0) / times.length;
    lines.push(
      `| ${id} | ${asked.length} | ${(run.requests.reduce((s, r) => s + r.usd, 0) / asked.length).toFixed(6)} | ${(median / 1000).toFixed(1)} | ${Math.round((mean * Math.ceil(Math.ceil(60 / run.batch) / CONCURRENCY)) / 1000)} | ${asked.filter((v) => v === null).length} | ${run.requests.filter((r) => r.error).length} |`,
    );
  }

  if (name !== 'unclear') {
    lines.push('', `## Set "${name}": counts per language`, '', '| Run | Language | Relevant missed | Irrelevant called relevant | Unusable |', '|---|---|---|---|---|');
    for (const id of ids) {
      for (const language of LANGUAGES) {
        const c = counts(items.filter((p) => chosen.has(p.key) && p.language === language), id);
        if (c.relevant + c.irrelevant + c.unusable === 0) continue;
        lines.push(`| ${id} | ${language} | ${c.missed} of ${c.relevant} | ${c.falseAlarms} of ${c.irrelevant} | ${c.unusable} |`);
      }
    }
    return lines.join('\n');
  }

  for (const language of LANGUAGES) {
    const some = items.filter((p) => p.language === language);
    const unclear = some.filter((p) => p.unclear);
    const app = some.map((p) => ({ ...p, unclear: p.jev >= 0.15 && p.jev <= 0.65 }));
    const corrected = some.map((p) => ({ ...p, relevant: p.third ?? p.relevant }));
    const views: [string, Post[]][] = [
      ['against the strong model', some],
      [`against the strong model, only posts unclear for ${JEV}`, app],
      ['against the third opinion where there is one, else the strong model', corrected],
    ];
    lines.push('', `## ${language}: ${unclear.length} unclear posts, ${unclear.filter((p) => p.relevant).length} relevant (${app.filter((p) => p.unclear).length} and ${app.filter((p) => p.unclear && p.relevant).length} for ${JEV})`);
    for (const [title, view] of views) {
      const measure = estimator(view);
      lines.push('', `### ${title}`, '', '| Run | Posts | Relevant missed | Irrelevant called relevant | Agreement | Called relevant per 100 relevant |', '|---|---|---|---|---|---|');
      for (const id of ids) {
        const n = view.filter((p) => p.unclear && typeof p.answers[id] === 'boolean').length;
        if (n < view.filter((p) => p.unclear).length * 0.9) continue;
        lines.push(`| ${id} | ${n} | ${range(measure(missed(id)))} | ${range(measure(falseAlarms(id)))} | ${range(measure(agreement(id)))} | ${Math.round(100 * calledPerRelevant(id)(view))} |`);
      }
    }
    const read = unclear.filter((p) => p.third !== null);
    lines.push('', `### Only the ${read.length} unclear posts with a third opinion (unweighted; the reader agrees with it in)`, '', '| Run | Agrees |', '|---|---|', `| the strong model | ${read.filter((p) => p.relevant === p.third).length} of ${read.length} |`);
    for (const id of ids) {
      const got = read.filter((p) => typeof p.answers[id] === 'boolean');
      if (got.length === read.length) lines.push(`| ${id} | ${got.filter((p) => p.answers[id] === p.third).length} of ${got.length} |`);
    }
  }

  lines.push('', '## Same verdict as with one post per request (unclear posts)', '', '| Run | Against one post per request |', '|---|---|');
  for (const [id, run] of Object.entries(runs)) {
    const single = `${run.model}|${run.effort}|1`;
    if (id === single || !runs[single]) continue;
    const s = sameVerdict(items.filter((p) => p.unclear), id, single);
    lines.push(`| ${id} | ${s.same} of ${s.of} |`);
  }

  lines.push('', '## Under the range (30 posts, counts)', '', '| Run | Relevant missed | Irrelevant called relevant |', '|---|---|---|');
  const under = new Set(setOf('below').map((p) => p.key));
  for (const id of ids) {
    const c = counts(items.filter((p) => under.has(p.key)), id);
    if (c.relevant + c.irrelevant === under.size) lines.push(`| ${id} | ${c.missed} of ${c.relevant} | ${c.falseAlarms} of ${c.irrelevant} |`);
  }
  return lines.join('\n');
}

if (values.report) {
  const result = report(setName);
  fs.writeFileSync(out(`report-${setName}.md`), result);
  console.log(result);
  process.exit(0);
}

// ------------------------------------------------------------------ asking

const id = `${values.model}|${effort}|${batch}${values.again ? `|${values.again}` : ''}`;
const run = (runs[id] ??= { model: values.model!, effort, batch, verdicts: {}, requests: [] });
const open = setOf(setName).filter((p) => run.verdicts[p.key] === undefined);
const spent = ledgerTotal(readFile(out('costs.md')) ?? '');

// The plan pays for a model of the Claude subscription, which OpenRouter doesn't list.
const price = onSubscription(values.model!) ? { promptPrice: 0, completionPrice: 0 } : (await listModels()).chat.find((m) => m.id === values.model);
if (!price) throw new Error(`OpenRouter doesn't list ${values.model}.`);
const [promptPrice, completionPrice] = [price.promptPrice ?? -1, price.completionPrice ?? -1];
// Below 0 is OpenRouter's own "it depends", for a model that picks another one: --max-usd couldn't hold it. 0 is a free model.
if (!(promptPrice >= 0 && completionPrice >= 0)) throw new Error(`OpenRouter gives no price for ${values.model}.`);
// From what this run cost so far; before that, from list prices and a guess at the answer with its thinking.
const paid = run.requests.reduce((s, r) => s + r.usd, 0);
const tried = Object.keys(run.verdicts).length;
const groups = [...questions].map(([projectId, question]) => ({ question, posts: shuffled(open.filter((p) => p.projectId === projectId), `order${values.again ?? ''}`) })).filter((g) => g.posts.length > 0);
const listed = groups.reduce((sum, { question, posts: some }) => {
  for (let at = 0; at < some.length; at += batch) {
    const { system, user } = readerPrompt(some.slice(at, at + batch), question);
    const outputTokens = (effort === 'none' ? 0 : 300) + 10 * batch;
    sum += ((system.length / 4 + user.length / 2.5) * promptPrice + outputTokens * completionPrice) / 1_000_000;
  }
  return sum;
}, 0);
const expected = tried > 0 ? (paid / tried) * open.length : listed;
console.error(`${open.length} posts to ask (${setName}), ${id}: about $${expected.toFixed(4)}. Spent so far: $${spent.toFixed(4)} of $${maxUsd}.`);
if (values.estimate || open.length === 0) process.exit(0);
if (spent + 1.5 * expected > maxUsd) {
  console.error('That could break the limit.');
  process.exit(1);
}

let calls = 0;
let cost = 0;
for (const { question, posts: some } of groups) {
  await readPosts(
    some.map((p): ReaderPost => ({ key: p.key, channel: p.channel, text: p.text })),
    question,
    { model: values.model!, effort, postsPerRequest: batch, concurrency: CONCURRENCY },
    (request, verdicts) => {
      run.requests.push({ posts: request.posts, ms: request.ms, usd: request.usage.costUsd, inputTokens: request.usage.inputTokens, outputTokens: request.usage.outputTokens, error: request.error });
      calls++;
      cost += request.usage.costUsd;
      for (const [key, verdict] of verdicts) run.verdicts[key] = verdict;
      fs.writeFileSync(out('reads.json'), JSON.stringify(runs, null, 1));
    },
  );
  // Asked and not answered: kept as unusable, so that a second run doesn't hide it.
  for (const p of some) run.verdicts[p.key] ??= null;
  fs.writeFileSync(out('reads.json'), JSON.stringify(runs, null, 1));
}
if (!fs.existsSync(out('costs.md'))) fs.writeFileSync(out('costs.md'), LEDGER_HEAD);
fs.appendFileSync(out('costs.md'), `${ledgerRow({ at: new Date().toISOString().slice(0, 16), language: setName, what: `read, ${batch} per request`, model: `${values.model} (effort ${effort})`, calls, costUsd: cost })}\n`);
console.error(`Paid $${cost.toFixed(5)} (${(cost / open.length).toFixed(6)} per post), ${open.filter((p) => run.verdicts[p.key] === null).length} unusable.`);
