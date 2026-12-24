import { parseArgs } from 'node:util';
import type { FilterBrief } from '../../src/server/pipeline/brief.js';
import type { JevInput } from '../../src/server/pipeline/jev.js';
import { paidUsage } from '../../src/server/usage.js';
import { mapPool } from '../../src/server/util.js';
import { isWithoutAnswer } from '../../src/shared/verdicts.js';
import type { JevVerdict } from '../../src/shared/types.js';
import { briefLanguage, judgePrompt, type JudgedPost, type JudgeVerdict } from './judge.js';
import { weigh, type Judged, type Scores } from './metrics.js';
import { drawSample, type UsablePost } from './sample.js';

/**
 * The Jev language measurement (spec #66): arguments, the paid questions and what is kept of their
 * answers. The models are ports, so tests run it without a network. Every answer is saved, so that a
 * second run pays only for what is new.
 */

export const DEFAULT_JUDGE = 'google/gemini-3.8-flash';

export const HELP = `Usage: npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language <code> --out <folder> [options]

Measures how well Jev judges posts in one language: a strong model judges a random sample of stored
posts, each alone and against the criteria Jev got, and the report compares the two. It makes live
OpenRouter calls and stops before the limit.

  --db <path>        the Digestgram database (required). It is opened read-only: point it at a COPY.
  --language <code>  the posts' language, e.g. fa or ru (required)
  --out <folder>     where answers, report, disagreements and costs.md go (required). The files hold
                     post text and channel names: keep the folder out of the repository.
  --posts <n>        sample size (default 300). A smaller sample is part of a bigger one, so trying 5
                     posts first costs nothing extra.
  --run a,b          only these runs (default: all, each post once)
  --judge <model>    the strong model (default ${DEFAULT_JUDGE})
  --effort <level>   its reasoning effort: none, minimal, low, medium or high (default low)
  --jev <model>      the decision model to ask again (default: jev.model in config.yaml)
  --translate-posts <model>
                     translate the posts into English with this model and ask Jev about them as well: it
                     shows whether the posts' language is the problem or the topic
  --seed <n>         another seed draws another sample (default 1)
  --max-usd <n>      limit for everything costs.md in the folder lists, this run included (default 1)
  --estimate         print what the run would cost and stop

To add a third opinion, answer <language>-disagreements.md in <language>-third-opinion.json as
{"<id>": true, ...} (true = the post is relevant) and run the same command again.
`;

export interface MeasureArgs {
  db: string;
  language: string;
  out: string;
  posts: number;
  runs: string[] | undefined;
  judge: string;
  effort: 'minimal' | 'low' | 'medium' | 'high' | null;
  jev: string | undefined;
  translator: string | undefined;
  seed: number;
  maxUsd: number;
  estimate: boolean;
}

export function parseMeasureArgs(argv: string[]): { ok: true; args: MeasureArgs } | { ok: false; error: string } {
  const text = { type: 'string' } as const;
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { db: text, language: text, out: text, posts: text, run: text, judge: text, effort: text, jev: text, 'translate-posts': text, seed: text, 'max-usd': text, estimate: { type: 'boolean' } },
      strict: true,
    }));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!values.db) return { ok: false, error: '--db <path> is required (point it at a copy of the database).' };
  if (!values.language) return { ok: false, error: '--language <code> is required, e.g. fa or ru.' };
  if (!values.out) return { ok: false, error: '--out <folder> is required.' };
  const posts = Number(values.posts ?? 300);
  const seed = Number(values.seed ?? 1);
  const maxUsd = Number(values['max-usd'] ?? 1);
  if (!Number.isInteger(posts) || posts < 1) return { ok: false, error: '--posts needs a whole number above 0.' };
  if (!Number.isInteger(seed)) return { ok: false, error: '--seed needs a whole number.' };
  if (!(maxUsd > 0)) return { ok: false, error: '--max-usd needs a number above 0.' };
  const effort = values.effort ?? 'low';
  if (!['none', 'minimal', 'low', 'medium', 'high'].includes(effort)) return { ok: false, error: '--effort is none, minimal, low, medium or high.' };
  return {
    ok: true,
    args: {
      db: values.db,
      language: values.language,
      out: values.out,
      posts,
      runs: values.run?.split(',').map((r) => r.trim()).filter(Boolean),
      judge: values.judge ?? DEFAULT_JUDGE,
      effort: effort === 'none' ? null : (effort as MeasureArgs['effort']),
      jev: values.jev,
      translator: values['translate-posts'],
      seed,
      maxUsd,
      estimate: values.estimate ?? false,
    },
  };
}

// ------------------------------------------------------------------ money

export interface Charge {
  what: string;
  model: string;
  calls: number;
  costUsd: number;
}

export const LEDGER_HEAD = '# Costs\n\n| When | Language | What | Model | Calls | USD |\n|---|---|---|---|---|---|\n';

export const ledgerRow = (r: Charge & { at: string; language: string }): string =>
  `| ${r.at} | ${r.language} | ${r.what} | ${r.model} | ${r.calls} | ${r.costUsd.toFixed(6)} |`;

export const ledgerTotal = (file: string): number =>
  [...file.matchAll(/\| (\d+\.\d+) \|$/gm)].reduce((sum, m) => sum + Number(m[1]), 0);

/** What the judge would cost for these posts, from the prices per million tokens. Rough on purpose, and rather too high. */
export function estimateCost(posts: UsablePost[], briefs: Map<string, FilterBrief>, price: { prompt: number; completion: number }): number {
  const ANSWER_TOKENS = 250;
  let tokens = 0;
  for (const post of posts) {
    const { system, user } = judgePrompt(post, briefs.get(post.projectId)!);
    // Persian and Cyrillic take about 2.5 characters per token, the English around them about 4.
    tokens += system.length / 4 + user.length / 2.5;
  }
  return (tokens * price.prompt + posts.length * ANSWER_TOKENS * price.completion) / 1_000_000;
}

// ------------------------------------------------------------------ the questions

/**
 * How Jev was asked: in the stored run, again with the criteria as the project has them, and with the
 * criteria in English and in the posts' own language. "written" is one of the last two, by project.
 * "translated" has the posts in English as well: it tells the language of the posts from a hard topic.
 */
export const ARMS = ['stored', 'written', 'english', 'own', 'translated'] as const;
export type Arm = (typeof ARMS)[number];

/** The answers a report measures: the stored ones, or the new ones when a stored run used another model than the one asked now. */
export const measuredArm = (jevModel: string, storedModels: string[]): 'stored' | 'written' =>
  storedModels.every((model) => model === jevModel) ? 'stored' : 'written';

/** Everything that was paid for, by model. */
export interface Answers {
  judge: Record<string, Record<string, JudgeVerdict>>;
  jev: Record<string, Record<string, Scores>>;
  /** Translated criteria by project and language. Read them: a bad translation spoils its arm. */
  criteria: Record<string, FilterBrief>;
  /** The posts in English. */
  translations: Record<string, Record<string, string>>;
}

export const emptyAnswers = (): Answers => ({ judge: {}, jev: {}, criteria: {}, translations: {} });

export interface MeasurePorts {
  judge(post: JudgedPost, brief: FilterBrief): Promise<{ verdict: JudgeVerdict | null; costUsd: number }>;
  askJev(posts: JevInput[], brief: FilterBrief): Promise<{ verdicts: Map<string, JevVerdict>; calls: number; costUsd: number }>;
  translate(brief: FilterBrief, language: string): Promise<{ brief: FilterBrief; costUsd: number }>;
  translatePost(text: string): Promise<{ text: string; costUsd: number }>;
  save(answers: Answers): void;
  charge(row: Charge): void;
}

export interface MeasureOptions {
  language: string;
  posts: number;
  seed: number;
  /** Names the strong model and its effort in the stored answers. */
  judgeId: string;
  jevModel: string;
  /** Translates the posts into English for the "translated" arm; without it there is none. */
  translator?: string;
  budgetUsd: number;
  concurrency: number;
}

export interface JudgedSample extends Judged {
  post: UsablePost;
  verdict: JudgeVerdict;
}

export interface MeasureResult {
  judged: JudgedSample[];
  sampled: number;
  /** The budget ran out before every post was judged. */
  stopped: boolean;
}

export async function measure(population: UsablePost[], briefs: Map<string, FilterBrief>, opts: MeasureOptions, answers: Answers, ports: MeasurePorts): Promise<MeasureResult> {
  const sample = drawSample(population, opts.posts, opts.seed);
  let left = opts.budgetUsd;
  const pay = (row: Charge) => {
    left -= row.costUsd;
    if (row.calls > 0 || row.costUsd > 0) ports.charge(row);
  };

  /** The project's criteria in this language, translated once. */
  const criteriaIn = async (projectId: string, brief: FilterBrief, language: string): Promise<FilterBrief> => {
    if (briefLanguage(brief) === language) return brief;
    const id = `${projectId} ${language}`;
    if (!answers.criteria[id]) {
      const charge = (costUsd: number) => pay({ what: 'translate the criteria', model: opts.judgeId, calls: 1, costUsd });
      const translated = await ports.translate(brief, language).catch((err: unknown) => {
        charge(paidUsage(err)?.costUsd ?? 0);
        throw err;
      });
      charge(translated.costUsd);
      answers.criteria[id] = translated.brief;
    }
    return answers.criteria[id]!;
  };

  const askJev = async (arm: Arm, what: string, posts: UsablePost[], language: string): Promise<void> => {
    const scores = (answers.jev[`${opts.jevModel} ${arm}`] ??= {});
    for (const [projectId, brief] of briefs) {
      const open = posts.filter((p) => p.projectId === projectId && !scores[p.key]);
      if (open.length === 0) continue;
      const res = await ports.askJev(open, await criteriaIn(projectId, brief, language));
      pay({ what, model: opts.jevModel, calls: res.calls, costUsd: res.costUsd });
      for (const [key, v] of res.verdicts) {
        if (!isWithoutAnswer(v.reason)) scores[key] = { relevance: v.relevance, signal: v.signal, kind: v.kind };
      }
      ports.save(answers);
    }
  };

  /** One paid call per post, several at a time. Returns true when it stopped because the budget would not last. */
  const askEach = async (what: string, model: string, posts: UsablePost[], ask: (post: UsablePost) => Promise<number>): Promise<boolean> => {
    let calls = 0;
    let paid = 0;
    let dearest = 0;
    let running = 0;
    let stopped = false;
    let failure: unknown = null;
    await mapPool(posts, opts.concurrency, async (post) => {
      if (stopped || failure) return;
      // Every call under way may turn out twice as dear as the dearest so far.
      if (paid + (running + 1) * dearest * 2 > left) {
        stopped = true;
        return;
      }
      running++;
      try {
        const costUsd = await ask(post);
        paid += costUsd;
        dearest = Math.max(dearest, costUsd);
        calls++;
        ports.save(answers);
      } catch (err) {
        paid += paidUsage(err)?.costUsd ?? 0;
        failure = err;
      } finally {
        running--;
      }
    });
    pay({ what, model, calls, costUsd: paid });
    if (failure) throw failure;
    return stopped;
  };

  // Jev first: it is cheap, and its price is known before the judge uses up the rest.
  await askJev('english', 'Jev, criteria in English', sample, 'en');
  await askJev('own', "Jev, criteria in the posts' language", sample, opts.language);

  if (opts.translator) {
    const texts = (answers.translations[opts.translator] ??= {});
    await askEach('translate the posts', opts.translator, sample.filter((p) => !texts[p.key]), async (post) => {
      const res = await ports.translatePost(post.text);
      texts[post.key] = res.text;
      return res.costUsd;
    });
    const inEnglish = sample.filter((p) => texts[p.key]).map((p) => ({ ...p, text: texts[p.key]! }));
    await askJev('translated', 'Jev, posts and criteria in English', inEnglish, 'en');
  }

  const verdicts = (answers.judge[opts.judgeId] ??= {});
  const stopped = await askEach('judge', opts.judgeId, sample.filter((p) => !verdicts[p.key]), async (post) => {
    const res = await ports.judge(post, briefs.get(post.projectId)!);
    if (res.verdict) verdicts[post.key] = res.verdict;
    return res.costUsd;
  });

  const scoresOf = (arm: Arm, key: string): Scores | undefined => answers.jev[`${opts.jevModel} ${arm}`]?.[key];
  const judged: JudgedSample[] = [];
  for (const post of sample) {
    const verdict = verdicts[post.key];
    const english = scoresOf('english', post.key);
    const own = scoresOf('own', post.key);
    const translated = opts.translator ? scoresOf('translated', post.key) : undefined;
    if (!verdict || !english || !own || (opts.translator && !translated)) continue;
    const written = briefLanguage(briefs.get(post.projectId)!) === opts.language ? own : english;
    judged.push({
      post,
      verdict,
      stored: post.stored.relevance,
      weight: 1,
      relevant: verdict.relevant && !verdict.excluded,
      arms: { stored: post.stored, written, english, own, ...(translated ? { translated } : {}) },
    });
  }
  return { judged: weigh(judged, population.map((p) => p.stored.relevance)), sampled: sample.length, stopped };
}
