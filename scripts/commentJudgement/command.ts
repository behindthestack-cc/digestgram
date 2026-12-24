/**
 * The measurement of comments (#124): a strong model and Jev judge the same stored comments, and the
 * answers are kept without any text. It opens no database and calls no Telegram.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { COMMENTS_WORDING } from '../../src/server/comments/question.js';
import { getConfig } from '../../src/server/config.js';
import { chat, decide, listModels, LlmError } from '../../src/server/llm.js';
import { openRouterKey } from '../../src/server/secrets.js';
import { roughTokens } from '../../src/server/selections/estimate.js';
import { paidUsage } from '../../src/server/usage.js';
import { DEFAULT_JUDGE } from '../jevLanguages/measure.js';
import { JUDGE_MAX_TOKENS, JUDGE_PER_REQUEST, judgePrompt, openQuestions, readJev, readJudge, requestsFor, type Request } from './ask.js';
import { CHECK_FILE, checkFile } from './check.js';
import { renderReport, summaryOf } from './report.js';
import { againstReference, OtherSample, type Reference } from './reference.js';
import { BadLine, keyOf, parseSample, type Sample, type SampleComment } from './input.js';
import { ANSWERS_FILE, featuresOf, readStored, spent, writeStored, type RequestRecord, type Stored } from './store.js';

export const DEFAULT_MAX_USD = 0.3;
const REPORT_FILE = 'report.md';
const SUMMARY_FILE = 'summary.json';

export const HELP = `Usage: npx tsx scripts/comment-judgement.ts --in <file.jsonl> --out <folder> [options]

How well do Jev and a strong model agree about stored comments? Both judge the comments of the file
with their posts, and report.md says how often they agree. It makes live OpenRouter calls and stops below the limit for the money.

  --in <file>        the sample: JSON lines, first the posts (post, lang, date, text), then the
                     comments (lang, n, post, answers, date, reactions, text)
  --out <folder>     where ${ANSWERS_FILE} (no texts) and ${CHECK_FILE} (WITH texts) go.
                     It may not be inside a git repository.
  --report-only      make report.md and summary.json again from ${ANSWERS_FILE}: no --in, no request
  --jev-only         ask only Jev
  --reference <answers.json> [more]
                     compare Jev with the strong verdicts of earlier folders instead, matched by post
                     and n: of several, only where they all say the same stance. Also with
                     --report-only.
  --estimate         print requests, tokens and dollars by model, and send nothing
  --first <n>        only the first n comments of a fixed order that mixes languages, posts and
                     answers; a later run asks only about what is left
  --max-usd <n>      limit for everything this folder was ever charged (default ${DEFAULT_MAX_USD})
  --judge <model>    the strong model (default ${DEFAULT_JUDGE})
`;

interface Args {
  in: string;
  out: string;
  reportOnly: boolean;
  jevOnly: boolean;
  references: string[];
  estimate: boolean;
  first: number | null;
  maxUsd: number;
  judge: string;
}

class Refused extends Error {}

function parse(argv: string[]): Args {
  const text = { type: 'string' } as const;
  let values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { reference: { type: 'string', multiple: true }, 'jev-only': { type: 'boolean' }, in: text, out: text, first: text, 'max-usd': text, judge: text, estimate: { type: 'boolean' }, 'report-only': { type: 'boolean' } }, strict: true }));
  } catch (err) {
    throw new Refused((err as Error).message);
  }
  const reportOnly = values['report-only'] ?? false;
  const references = values.reference ? [...values.reference, ...positionals] : [];
  if (!values.reference && positionals.length) throw new Refused(`Unexpected argument ${positionals[0]}.`);
  if (!values.in && !reportOnly) throw new Refused('--in <file.jsonl> is required.');
  if (!values.out) throw new Refused('--out <folder> is required.');
  const first = values.first === undefined ? null : Number(values.first);
  const maxUsd = Number(values['max-usd'] ?? DEFAULT_MAX_USD);
  if (first !== null && (!Number.isInteger(first) || first < 1)) throw new Refused('--first needs a whole number above 0.');
  if (!(maxUsd >= 0)) throw new Refused('--max-usd needs a number.');
  return { in: values.in ?? '', reportOnly, jevOnly: values['jev-only'] ?? false, references, out: path.resolve(values.out), estimate: values.estimate ?? false, first, maxUsd, judge: values.judge ?? DEFAULT_JUDGE };
}

function inRepository(dir: string): boolean {
  let at = dir;
  while (!fs.existsSync(at)) at = path.dirname(at);
  for (at = fs.realpathSync(at); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return true;
    if (at === path.dirname(at)) return false;
  }
}

/**
 * Comments in an order that takes the languages in turn, within a language its posts, and within a
 * post the answers to comments and the others. A first part of it has some of each.
 */
export function mixed(comments: SampleComment[]): SampleComment[] {
  const turns = (groups: SampleComment[][]): SampleComment[] => {
    const out: SampleComment[] = [];
    for (let i = 0; groups.some((g) => i < g.length); i++) for (const g of groups) if (i < g.length) out.push(g[i]!);
    return out;
  };
  const by = (list: SampleComment[], of: (c: SampleComment) => unknown): SampleComment[][] => {
    const groups = new Map<unknown, SampleComment[]>();
    for (const c of list) groups.set(of(c), [...(groups.get(of(c)) ?? []), c]);
    return [...groups.values()];
  };
  return turns(by(comments, (c) => c.lang).map((l) => turns(by(l, (c) => c.post).map((p) => turns(by(p, (c) => c.answers !== null))))));
}

function stored(args: Args, sample: Sample): Stored {
  const fresh: Stored = {
    format: 1,
    wording: COMMENTS_WORDING,
    jevModel: getConfig().jev.model,
    judgeModel: args.judge,
    hostileFrom: getConfig().comments.hostileFrom,
    posts: sample.posts.map(({ post, lang }) => ({ post, lang })),
    comments: sample.comments.map((c) => ({ n: c.n, post: c.post, lang: c.lang, features: featuresOf(c), hasText: c.text !== '', postHasText: sample.posts[c.post - 1]!.text.trim() !== '' })),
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

function planned(sample: Sample, chosen: SampleComment[], kept: Stored, prices: { jev: Price; judge: Price | null }): Planned[] {
  const { maxCharsPerPost, maxCharsPerRequest } = getConfig().jev;
  const limits = { maxCharsPerPost, maxCharsPerRequest };
  const usd = (price: Price, tokensIn: number, tokensOut: number) => (tokensIn * price.prompt + tokensOut * price.completion) / 1_000_000;
  const jev = requestsFor(sample, openQuestions(sample, chosen, kept.jev), limits).map((r): Planned => {
    const tokensIn = Math.ceil(roughTokens(JSON.stringify(r.request.state) + JSON.stringify(r.request.questions)));
    // Jev's price for an answer is by question.
    const tokensOut = r.request.index.size;
    const expected = usd(prices.jev, tokensIn, tokensOut);
    return { ...r, role: 'jev', tokensIn, tokensOut, expected, most: expected * 2 };
  });
  const strong = prices.judge;
  const judge = !strong ? [] : requestsFor(sample, openQuestions(sample, chosen, kept.judge), limits, JUDGE_PER_REQUEST).map((r): Planned => {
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
    if (!found || found.promptPrice === null || found.completionPrice === null) throw new Refused(`OpenRouter gives no price for ${model}.`);
    return { prompt: found.promptPrice, completion: found.completionPrice };
  };
  return { jev: of(lists.decisions, jevModel), judge: args.jevOnly ? null : of(lists.chat, args.judge) };
}

/** Sends one request, stores what it says and what it cost. */
async function send(plan: Planned, kept: Stored, out: string): Promise<RequestRecord> {
  const model = plan.role === 'jev' ? kept.jevModel : kept.judgeModel;
  // Written before it is sent, with the most it can cost: a run that is killed still counts it.
  const record: RequestRecord = { at: new Date().toISOString().slice(0, 19), model, role: plan.role, comments: plan.comments, tokensIn: 0, tokensOut: 0, costUsd: plan.most, costUnknown: true, ms: 0, outcome: 'no answer: the run was stopped', cutOff: 0, empty: 0, refused: 0, missing: plan.comments, outside: 0 };
  kept.requests.push(record);
  writeStored(out, kept);
  const started = Date.now();
  const charge = (usage: { inputTokens: number; outputTokens: number; costUsd: number }) => {
    Object.assign(record, { tokensIn: usage.inputTokens, tokensOut: usage.outputTokens, costUsd: usage.costUsd });
    delete record.costUnknown;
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
    const sentUnanswered = !usage && !(err instanceof LlmError && (err.status !== undefined || err.noAnswer === 'not_connected'));
    if (!sentUnanswered) charge(usage ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 });
  }
  record.ms = Date.now() - started;
  writeStored(out, kept);
  return record;
}

async function judge(args: Args, say: (line: string) => void): Promise<void> {
  if (!args.estimate && inRepository(args.out)) throw new Refused('--out is inside a git repository, and the check file holds texts. Take a folder outside of it.');
  if (!fs.existsSync(args.in)) throw new Refused(`No file at ${args.in}.`);
  const sample = parseSample(fs.readFileSync(args.in, 'utf8'));
  const kept = stored(args, sample);
  compared(args, kept);
  if (!openRouterKey()) throw new Refused('No OpenRouter key is set: put OPENROUTER_API_KEY into the environment or .env.');
  const chosen = args.first === null ? sample.comments : mixed(sample.comments).slice(0, args.first);
  const price = await prices(args, kept.jevModel);
  const open = planned(sample, chosen, kept, price);

  say(`${sample.posts.length} posts, ${sample.comments.length} comments; ${chosen.length} chosen. Charged in this folder so far: $${spent(kept).toFixed(4)}.`);
  for (const [role, model] of [['jev', kept.jevModel], ['judge', kept.judgeModel]] as const) {
    const rate = price[role];
    if (!rate) continue;
    const mine = open.filter((p) => p.role === role);
    const sum = (of: (p: Planned) => number) => mine.reduce((n, p) => n + of(p), 0);
    say(`${model}: ${mine.length} requests, about ${sum((p) => p.tokensIn)} tokens in and ${sum((p) => p.tokensOut)} out, about $${sum((p) => p.expected).toFixed(4)} ($${rate.prompt.toFixed(3)} in, $${rate.completion.toFixed(3)} out per million)`);
  }
  if (args.estimate) return;

  fs.mkdirSync(args.out, { recursive: true });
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
    if (err instanceof Refused || err instanceof BadLine || err instanceof OtherSample) {
      say(err.message);
      return 2;
    }
    throw err;
  }
}
