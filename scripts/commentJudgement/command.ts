/**
 * The measurement of comments (#124): a strong model and Jev judge the same stored comments, and the
 * answers are kept without any text. It calls no Telegram, and reads nothing but the OpenRouter key out
 * of the app's database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { COMMENTS_WORDING } from '../../src/server/comments/question.js';
import { absolutePath, getConfig } from '../../src/server/config.js';
import { openReadOnlyDb } from '../../src/server/db.js';
import { chat, decide, listModels, LlmError } from '../../src/server/llm.js';
import { openRouterKey } from '../../src/server/secrets.js';
import { roughTokens } from '../../src/server/selections/estimate.js';
import { DatabaseRefusal } from '../../src/server/upgrade.js';
import { paidUsage, type Usage } from '../../src/server/usage.js';
import { DEFAULT_JUDGE } from '../jevLanguages/measure.js';
import { JUDGE_MAX_TOKENS, JUDGE_PER_REQUEST, judgePrompt, openQuestions, readJev, readJudge, requestsFor, type Request } from './ask.js';
import { CHECK_FILE, checkFile } from './check.js';
import { renderReport, summaryOf } from './report.js';
import { againstReference, NoReference, type Reference } from './reference.js';
import { BadLine, keyOf, parseSample, type Sample } from './input.js';
import { ANSWERS_FILE, featuresOf, readStored, spent, writeStored, type RequestRecord, type Stored } from './store.js';

export const DEFAULT_MAX_USD = 0.3;
const REPORT_FILE = 'report.md';
const SUMMARY_FILE = 'summary.json';

export const HELP = `Usage: npx tsx scripts/comment-judgement.ts --in <file.jsonl> --out <folder> [options]

How well do Jev and a strong model agree about stored comments? Both judge the comments of the file
with their posts, and report.md says how often they agree. It makes live OpenRouter calls and stops
below the limit for the money.

  --in <file>        the sample: JSON lines, first the posts (post, lang, date, text), then the
                     comments (lang, n, post, answers, date, reactions, text). The report takes it
                     that the posts of a language come from one channel.
  --out <folder>     where ${ANSWERS_FILE} (no texts) and ${CHECK_FILE} (WITH texts) go.
                     It may not be inside a git repository.
  --report-only      make report.md and summary.json again from ${ANSWERS_FILE}: no --in, no request
  --reference <answers.json> [more]
                     ask only Jev, and compare it with the strong verdicts of earlier folders, matched
                     by post and n: of several, only where they all say the same stance. Also with
                     --report-only.
  --estimate         print requests, tokens and dollars by model, and ask no model
  --max-usd <n>      limit for everything this folder was ever charged (default ${DEFAULT_MAX_USD})
  --judge <model>    the strong model (default ${DEFAULT_JUDGE})
`;

interface Args {
  in: string;
  out: string;
  reportOnly: boolean;
  references: string[];
  estimate: boolean;
  maxUsd: number;
  judge: string;
}

class Refused extends Error {}

function parse(argv: string[]): Args {
  const text = { type: 'string' } as const;
  let values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { reference: { type: 'string', multiple: true }, in: text, out: text, 'max-usd': text, judge: text, estimate: { type: 'boolean' }, 'report-only': { type: 'boolean' } }, strict: true }));
  } catch (err) {
    throw new Refused((err as Error).message);
  }
  const reportOnly = values['report-only'] ?? false;
  const references = values.reference ? [...values.reference, ...positionals] : [];
  if (!values.reference && positionals.length) throw new Refused(`Unexpected argument ${positionals[0]}.`);
  if (!values.in && !reportOnly) throw new Refused('--in <file.jsonl> is required.');
  if (!values.out) throw new Refused('--out <folder> is required.');
  const maxUsd = Number(values['max-usd'] ?? DEFAULT_MAX_USD);
  if (!(maxUsd >= 0)) throw new Refused('--max-usd needs a number.');
  return { in: values.in ?? '', reportOnly, references, out: path.resolve(values.out), estimate: values.estimate ?? false, maxUsd, judge: values.judge ?? DEFAULT_JUDGE };
}

function inRepository(dir: string): boolean {
  let at = dir;
  while (!fs.existsSync(at)) at = path.dirname(at);
  for (at = fs.realpathSync(at); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return true;
    if (at === path.dirname(at)) return false;
  }
}

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * Marks the folder as taken, and returns what takes the mark away. Two runs at the same time would
 * each hold the limit for itself and overwrite the other's answers and costs.
 */
function takeFolder(out: string): () => void {
  fs.mkdirSync(out, { recursive: true });
  const mark = path.join(out, 'running.pid');
  try {
    fs.writeFileSync(mark, String(process.pid), { flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    const pid = Number(fs.readFileSync(mark, 'utf8'));
    if (pid > 0 && isRunning(pid)) throw new Refused(`Another run (process ${pid}) is writing into this folder. Wait for its end.`);
    // Left behind by a run that was killed.
    fs.writeFileSync(mark, String(process.pid));
  }
  return () => fs.rmSync(mark, { force: true });
}

function stored(args: Args, sample: Sample): Stored {
  const fresh: Stored = {
    format: 1,
    wording: COMMENTS_WORDING,
    jevModel: getConfig().jev.model,
    judgeModel: args.judge,
    hostileFrom: getConfig().comments.hostileFrom,
    posts: sample.posts.map(({ post, lang }) => ({ post, lang })),
    comments: sample.comments.map((c) => ({ n: c.n, post: c.post, lang: c.lang, features: featuresOf(c), hasText: c.text.trim() !== '', postHasText: sample.posts[c.post - 1]!.text.trim() !== '' })),
    jev: {},
    judge: {},
    requests: [],
  };
  const old = readStored(args.out);
  if (!old) return fresh;
  const same = (key: keyof Stored) => JSON.stringify(old[key]) === JSON.stringify(fresh[key]);
  const changed = (['wording', 'jevModel', 'judgeModel', 'posts', 'comments'] as const).filter((k) => !same(k));
  if (changed.length) throw new Refused(`${ANSWERS_FILE} in this folder was made with another ${changed.join(', ')}. Its answers can't be mixed with these: take another folder, and take off the limit what this one was charged ($${spent(old).toFixed(4)}).`);
  return old;
}

interface Price {
  prompt: number;
  completion: number;
}

interface Planned extends Request {
  role: 'jev' | 'judge';
  tokensIn: number;
  tokensOut: number;
  /** What it is expected to cost, and the most it can cost. */
  expected: number;
  most: number;
}

/** Tokens a model is taken to write for each comment, and to think for each request. */
const JUDGE_TOKENS = { comment: 40, request: 1000 };

function planned(sample: Sample, kept: Stored, prices: { jev: Price; judge: Price | null }): Planned[] {
  const { maxCharsPerPost, maxCharsPerRequest } = getConfig().jev;
  const limits = { maxCharsPerPost, maxCharsPerRequest };
  const usd = (price: Price, tokensIn: number, tokensOut: number) => (tokensIn * price.prompt + tokensOut * price.completion) / 1_000_000;
  const jev = requestsFor(sample, openQuestions(sample, kept.jev), limits).map((r): Planned => {
    const tokensIn = Math.ceil(roughTokens(JSON.stringify(r.request.state) + JSON.stringify(r.request.questions)));
    // Jev's price for an answer is by question.
    const tokensOut = r.request.index.size;
    const expected = usd(prices.jev, tokensIn, tokensOut);
    return { ...r, role: 'jev', tokensIn, tokensOut, expected, most: expected * 2 };
  });
  const strong = prices.judge;
  const judge = !strong ? [] : requestsFor(sample, openQuestions(sample, kept.judge), limits, JUDGE_PER_REQUEST).map((r): Planned => {
    const { system, user } = judgePrompt(r.request);
    const tokensIn = Math.ceil(roughTokens(system + user));
    const tokensOut = JUDGE_TOKENS.request + r.comments * JUDGE_TOKENS.comment;
    // Sent once, so it costs at most one answer that fills its room; the tokens in with a margin.
    const most = usd(strong, tokensIn * 2, JUDGE_MAX_TOKENS);
    return { ...r, role: 'judge', tokensIn, tokensOut, expected: usd(strong, tokensIn, tokensOut), most };
  });
  return [...jev, ...judge];
}

async function prices(args: Args, jevModel: string): Promise<{ jev: Price; judge: Price | null }> {
  const lists = await listModels();
  const of = (list: typeof lists.chat, model: string): Price => {
    const found = list.find((m) => m.id === model);
    const [prompt, completion] = [found?.promptPrice ?? -1, found?.completionPrice ?? -1];
    // Below 0 is OpenRouter's own "it depends", for a model that picks another one.
    if (!(prompt >= 0 && completion >= 0)) throw new Refused(`OpenRouter gives no price for ${model}.`);
    return { prompt, completion };
  };
  return { jev: of(lists.decisions, jevModel), judge: args.references.length ? null : of(lists.chat, args.judge) };
}

/** Sends one request, stores what it says and what it cost. */
async function send(plan: Planned, kept: Stored, out: string): Promise<RequestRecord> {
  const model = plan.role === 'jev' ? kept.jevModel : kept.judgeModel;
  // Written before it is sent, with the most it can cost: a run that is killed still counts it.
  const record: RequestRecord = { at: new Date().toISOString().slice(0, 19), model, role: plan.role, comments: plan.comments, tokensIn: 0, tokensOut: 0, costUsd: plan.most, costUnknown: true, ms: 0, outcome: 'no answer: the run was stopped', cutOff: 0, empty: 0, refused: 0, missing: plan.comments, outside: 0 };
  kept.requests.push(record);
  writeStored(out, kept);
  const started = Date.now();
  const costs = (usd: number) => {
    record.costUsd = usd;
    delete record.costUnknown;
  };
  const charge = (usage: Usage) => {
    Object.assign(record, { tokensIn: usage.inputTokens, tokensOut: usage.outputTokens });
    // An answer that doesn't say its cost comes here with 0, and is counted with the most it can be.
    if (usage.costUsd > 0) costs(usage.costUsd);
  };
  const keep = <V>(into: Record<string, V>, read: { verdicts: Map<number, V>; refused: number; outside: number; missing: number }) => {
    for (const [n, verdict] of read.verdicts) {
      const key = keyOf({ post: plan.post, n });
      into[key] = { ...into[key], ...verdict };
    }
    Object.assign(record, { refused: read.refused, outside: read.outside, missing: read.missing, outcome: 'ok' });
  };
  try {
    if (plan.role === 'jev') {
      const res = await decide({ model, state: plan.request.state, questions: plan.request.questions });
      charge(res.usage);
      keep(kept.jev, readJev(res.answers, plan.request));
    } else {
      const res = await chat({ model, ...judgePrompt(plan.request), json: true, temperature: 0, maxTokens: JUDGE_MAX_TOKENS, reasoningEffort: 'low', attempts: 1 });
      charge(res.usage);
      keep(kept.judge, readJudge(res.text, plan.request));
      if (res.cutOff) {
        record.cutOff = 1;
        record.outcome = 'cut off';
      }
    }
  } catch (err) {
    // The app's own words: what a model or a connection said is not repeated.
    record.outcome = err instanceof LlmError ? err.message : 'the request failed';
    const usage = paidUsage(err);
    if (err instanceof LlmError && err.cutOff) record.cutOff = 1;
    if (/empty response/.test(record.outcome)) record.empty = 1;
    if (usage) charge(usage);
    // Refused or never sent, so it cost nothing. Any other failure may have been paid for.
    else if (err instanceof LlmError && (err.status !== undefined || err.noAnswer === 'not_connected')) costs(0);
  }
  record.ms = Date.now() - started;
  writeStored(out, kept);
  return record;
}

async function judge(args: Args, say: (line: string) => void): Promise<void> {
  if (!args.estimate && inRepository(args.out)) throw new Refused('--out is inside a git repository, and the check file holds texts. Take a folder outside of it.');
  if (!fs.existsSync(args.in)) throw new Refused(`No file at ${args.in}.`);
  const sample = parseSample(fs.readFileSync(args.in, 'utf8'));
  // The key may be in the app's database. Read-only, or looking for it would convert the database.
  const database = absolutePath(getConfig().storage.dbPath);
  if (fs.existsSync(database)) openReadOnlyDb(database);
  if (!openRouterKey()) throw new Refused('No OpenRouter key is set: put OPENROUTER_API_KEY into the environment or .env.');
  if (args.estimate) return ask(args, sample, say);
  const leaveFolder = takeFolder(args.out);
  try {
    await ask(args, sample, say);
  } finally {
    leaveFolder();
  }
}

async function ask(args: Args, sample: Sample, say: (line: string) => void): Promise<void> {
  const kept = stored(args, sample);
  // Before anything is paid: a reference that can't be used stops the run.
  compared(args, kept);
  const price = await prices(args, kept.jevModel);
  const open = planned(sample, kept, price);

  say(`${sample.posts.length} posts, ${sample.comments.length} comments. Charged in this folder so far: $${spent(kept).toFixed(4)}.`);
  for (const [role, model] of [['jev', kept.jevModel], ['judge', kept.judgeModel]] as const) {
    const rate = price[role];
    if (!rate) continue;
    const mine = open.filter((p) => p.role === role);
    const sum = (of: (p: Planned) => number) => mine.reduce((n, p) => n + of(p), 0);
    say(`${model}: ${mine.length} requests, about ${sum((p) => p.tokensIn)} tokens in and ${sum((p) => p.tokensOut)} out, about $${sum((p) => p.expected).toFixed(4)} ($${rate.prompt.toFixed(3)} in, $${rate.completion.toFixed(3)} out per million)`);
  }
  if (args.estimate) return;

  writeStored(args.out, kept);
  let failures = 0;
  for (const [i, plan] of open.entries()) {
    if (spent(kept) + plan.most > args.maxUsd) {
      say(`Stopped before request ${i + 1} of ${open.length}: it can cost up to $${plan.most.toFixed(4)}, and $${spent(kept).toFixed(4)} of the limit of $${args.maxUsd} are charged. Run again with a higher --max-usd to go on.`);
      break;
    }
    const record = await send(plan, kept, args.out);
    say(`${i + 1}/${open.length} ${record.model}: ${record.comments} comments, ${record.outcome}${record.missing ? `, ${record.missing} without a verdict` : ''}, $${record.costUsd.toFixed(5)}`);
    failures = record.outcome === 'ok' || record.outcome === 'cut off' ? 0 : failures + 1;
    if (failures === 3) {
      say('Stopped: three requests in a row failed. What was answered is kept.');
      break;
    }
  }
  fs.writeFileSync(path.join(args.out, CHECK_FILE), checkFile(sample, compared(args, kept).stored));
  writeReport(args, kept, say);
  say(`Answers (no texts): ${path.join(args.out, ANSWERS_FILE)}. To read by hand, WITH TEXTS: ${path.join(args.out, CHECK_FILE)}. Charged in this folder: $${spent(kept).toFixed(4)}.`);
}

/** The answers as they are reported: with a reference in the strong model's place where one is named. */
const compared = (args: Args, kept: Stored): { stored: Stored; reference?: Reference } =>
  args.references.length ? againstReference(kept, args.references) : { stored: kept };

function writeReport(args: Args, kept: Stored, say: (line: string) => void): void {
  const { out } = args;
  const { stored, reference } = compared(args, kept);
  fs.writeFileSync(path.join(out, REPORT_FILE), renderReport(stored, reference));
  fs.writeFileSync(path.join(out, SUMMARY_FILE), `${JSON.stringify(summaryOf(stored), null, 1)}\n`);
  say(`Report (no texts): ${path.join(out, REPORT_FILE)}. For the app: ${path.join(out, SUMMARY_FILE)}.`);
}

/** The command. Gives its exit code. */
export async function run(argv: string[], say: (line: string) => void): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) {
    say(HELP);
    return 0;
  }
  try {
    const args = parse(argv);
    if (!args.reportOnly) await judge(args, say);
    else {
      const kept = readStored(args.out);
      if (!kept) throw new Refused(`No ${ANSWERS_FILE} in ${args.out}.`);
      writeReport(args, kept, say);
    }
    return 0;
  } catch (err) {
    if (err instanceof Refused || err instanceof BadLine || err instanceof NoReference || err instanceof DatabaseRefusal) {
      say(err.message);
      return 2;
    }
    throw err;
  }
}
