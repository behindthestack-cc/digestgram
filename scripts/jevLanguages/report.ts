import { createHash } from 'node:crypto';
import { applyThresholds, DROPPED_KINDS } from '../../src/server/pipeline/jev.js';
import {
  agreement,
  estimator,
  irrelevantKept,
  irrelevantShare,
  keptTotal,
  lossReasons,
  missed,
  ranking,
  recommend,
  relevantShare,
  type Estimate,
  type Judged,
  type Limits,
  type Metric,
} from './metrics.js';
import { ARMS, type Arm, type JudgedSample, type MeasureResult } from './measure.js';
import type { UsablePost } from './sample.js';

/** The Jev language measurement's report. It holds numbers only: no post, channel or project name. */

/** 0.05 to `to`, in steps of 0.05. */
const steps = (to: number): number[] => Array.from({ length: Math.round(to * 20) }, (_, i) => (i + 1) / 20);

// ------------------------------------------------------------------ the third opinion

export interface Disagreement {
  /** Made from the post, so an answer stays valid when the sample or a verdict changes. */
  id: string;
  direction: 'missed' | 'irrelevantKept';
  item: JudgedSample;
}

const hash = (text: string): string => createHash('sha256').update(text).digest('hex');

function disagreements(judged: JudgedSample[], arm: Arm, limits: Limits): Disagreement[] {
  return judged
    .filter((item) => applyThresholds(item.arms[arm]!, { ...limits, dropKinds: DROPPED_KINDS }).keep !== item.relevant)
    .map((item) => ({ id: hash(item.post.key).slice(0, 8), direction: item.relevant ? 'missed' : 'irrelevantKept', item }));
}

/**
 * Up to `n` posts on which the stored run and the strong model disagree, half from each direction where
 * there are enough. A post is picked with a chance that follows its weight, so the share in which the
 * strong model was right needs no weighting.
 */
export function pickDisagreements(judged: JudgedSample[], limits: Limits, n: number, seed: number): Disagreement[] {
  const u = (key: string) => (parseInt(hash(`third|${seed}|${key}`).slice(0, 12), 16) + 1) / 2 ** 48;
  const order = (d: Disagreement) => -Math.log(u(d.item.post.key)) / d.item.weight;
  const wrong = disagreements(judged, 'stored', limits).sort((a, b) => order(a) - order(b));
  const of = (direction: Disagreement['direction']) => wrong.filter((d) => d.direction === direction);
  const missedOnes = of('missed').slice(0, Math.max(Math.floor(n / 2), n - of('irrelevantKept').length));
  // Ordered by id, so that the order doesn't tell the reader who kept what.
  return [...missedOnes, ...of('irrelevantKept').slice(0, n - missedOnes.length)].sort((a, b) => (a.id < b.id ? -1 : 1));
}

export interface ThirdOpinion {
  missed: { read: number; judgeRight: number };
  irrelevantKept: { read: number; judgeRight: number };
}

/** `answers[id]` is true when the reader finds the post relevant. */
export function thirdOpinion(judged: JudgedSample[], arm: Arm, limits: Limits, answers: Record<string, boolean>): ThirdOpinion {
  const read = disagreements(judged, arm, limits).filter((d) => answers[d.id] !== undefined);
  const tally = (direction: Disagreement['direction']) => {
    const some = read.filter((d) => d.direction === direction);
    return { read: some.length, judgeRight: some.filter((d) => answers[d.id] === d.item.relevant).length };
  };
  return { missed: tally('missed'), irrelevantKept: tally('irrelevantKept') };
}

/** The missed share when only the part of the disagreements that the third opinion confirmed counts. Agreements are taken as right. */
export function correctedMissed(items: Judged[], arm: Arm, limits: Limits, third: ThirdOpinion): number {
  const kept = keptTotal(arm, limits)(items);
  const wronglyKept = irrelevantKept(arm, limits)(items);
  const relevant = relevantShare(items) * items.reduce((sum, i) => sum + i.weight, 0);
  const right = (t: { read: number; judgeRight: number }) => (t.read ? t.judgeRight / t.read : 1);
  const reallyMissed = (relevant - (kept - wronglyKept)) * right(third.missed);
  const reallyKept = kept - wronglyKept * right(third.irrelevantKept);
  return reallyMissed / (reallyMissed + reallyKept);
}

// ------------------------------------------------------------------ the report

const percent = (v: number): string => (Number.isNaN(v) ? 'n/a' : `${Math.round(v * 100)}%`);
const count = (v: number): string => String(Math.round(v));
const range = (e: Estimate, f = percent): string => `${f(e.value)} (${f(e.low)}–${f(e.high)})`;

export interface ReportInput {
  language: string;
  population: UsablePost[];
  result: MeasureResult;
  /** The app's defaults. */
  limits: Limits;
  judgeId: string;
  jevModel: string;
  /** `jev.maxCharsPerPost`: Jev reads no further. */
  cutAt: number;
  /** The answers the thresholds are measured on: the stored run's, or a newly asked model's. */
  main: Arm;
  /** The reader's answers by disagreement id. */
  third: Record<string, boolean> | null;
  /** Random draws behind each range. */
  draws?: number;
}

export function renderReport({ language, population, result, limits, judgeId, jevModel, cutAt, main, third, draws }: ReportInput): string {
  const items = result.judged;
  const measured = estimator(items, { draws });
  const scaled = (metric: Metric): Metric => (i) => (metric(i) * 1000) / population.length;
  const at = (relevanceThreshold: number, minSignal = limits.minSignal): Limits => ({ relevanceThreshold, minSignal });
  const relevances = [...new Set([...steps(0.9), limits.relevanceThreshold])].sort((a, b) => a - b);
  const signals = [...new Set([0, ...steps(1).filter((s) => s < limits.minSignal), limits.minSignal])];

  const out = [
    `# ${jevModel} on posts in "${language}"`,
    '',
    `${population.length} usable posts, ${result.sampled} sampled, ${items.length} judged by ${judgeId}${result.stopped ? ' (stopped at the spending limit)' : ''}. Numbers are weighted back to the stored distribution of scores; brackets are 90% ranges. Thresholds are measured on the answers "${main}".`,
    '',
    `Relevant according to the strong model: ${range(measured(relevantShare))} of all posts. Chance that a relevant post scores above an irrelevant one: ${range(measured(ranking(main)))}.`,
    '',
    '## Relevance threshold',
    '',
    `With the default signal threshold of ${limits.minSignal}.`,
    '',
    '| Relevance threshold | Relevant posts missed | Irrelevant among the kept | Kept per 1,000 | Irrelevant kept per 1,000 | Agreement |',
    '|---|---|---|---|---|---|',
  ];
  for (const t of relevances) {
    const l = at(t);
    out.push(
      `| ${t}${t === limits.relevanceThreshold ? ' (default)' : ''} | ${range(measured(missed(main, l)))} | ${range(measured(irrelevantShare(main, l)))} | ${count(scaled(keptTotal(main, l))(items))} | ${range(measured(scaled(irrelevantKept(main, l))), count)} | ${range(measured(agreement(main, l)))} |`,
    );
  }

  const low = relevances.filter((t) => t <= limits.relevanceThreshold);
  out.push('', '## Both thresholds', '', 'Relevant posts missed / irrelevant posts kept per 1,000.', '', `| Relevance threshold | ${signals.map((s) => `Signal ${s}`).join(' | ')} |`, `|---|${signals.map(() => '---|').join('')}`);
  for (const t of low) {
    out.push(`| ${t} | ${signals.map((s) => `${percent(missed(main, at(t, s))(items))} / ${count(scaled(irrelevantKept(main, at(t, s)))(items))}`).join(' | ')} |`);
  }

  const pairs = low.flatMap((t) => signals.map((s) => at(t, s)));
  const advice = recommend(pairs.map((l) => ({ limits: l, missed: missed(main, l)(items), irrelevant: irrelevantKept(main, l)(items) })), limits);
  out.push(
    '',
    '## Default and recommendation',
    '',
    {
      keep: `Keep the default of ${limits.relevanceThreshold}: it misses no more than a third of the relevant posts.`,
      lower: `Lower the relevance threshold from ${limits.relevanceThreshold} to ${advice.limits?.relevanceThreshold}: the highest one that misses less than a fifth of the relevant posts.`,
      'lower both': `Lower the relevance threshold from ${limits.relevanceThreshold} to ${advice.limits?.relevanceThreshold} and the signal threshold from ${limits.minSignal} to ${advice.limits?.minSignal}. Relevance alone is not enough: at any relevance threshold, signal ${limits.minSignal} drops too many. Of the pairs that miss less than a fifth, this one lets the fewest irrelevant posts in.`,
      warn: 'No thresholds miss less than a fifth of the relevant posts. Warn for this language and measure another decision model.',
      unknown: 'None: no judged post was relevant. Judge more posts.',
    }[advice.verdict],
  );

  const compared = advice.limits && advice.limits !== limits ? [limits, advice.limits] : [limits];
  const opinions = compared.map((l) => (third ? thirdOpinion(items, main, l, third) : null));
  const row = (name: string, cell: (l: Limits, i: number) => string) => out.push(`| ${name} | ${compared.map(cell).join(' | ')} |`);
  out.push('', `| | ${compared.map((l) => `Relevance ${l.relevanceThreshold}, signal ${l.minSignal}`).join(' | ')} |`, `|---|${compared.map(() => '---|').join('')}`);
  row('Relevant posts missed', (l) => range(measured(missed(main, l))));
  // Which share of the disagreements was confirmed is known for the default only: that is where they were picked.
  if (opinions[0]) row('Missed, corrected by the third opinion', (l) => percent(correctedMissed(items, main, l, opinions[0]!)));
  row('Irrelevant among the kept', (l) => range(measured(irrelevantShare(main, l))));
  row('Kept per 1,000', (l) => range(measured(scaled(keptTotal(main, l))), count));
  row('Irrelevant kept per 1,000', (l) => range(measured(scaled(irrelevantKept(main, l))), count));
  row('Agreement', (l) => range(measured(agreement(main, l))));
  if (opinions[0]) {
    const o = opinions[0];
    out.push(
      '',
      `Third opinion, at the default: of ${o.missed.read} posts read that the strong model finds relevant and Jev drops, the reader sided with the strong model in ${o.missed.judgeRight}; of ${o.irrelevantKept.read} that it finds irrelevant and Jev keeps, in ${o.irrelevantKept.judgeRight}.`,
    );
  }

  out.push('', '## What loses the relevant posts', '', 'Share of the relevant posts, counted at the first test they fail.', '', '| Thresholds | Relevance | Signal | Kind |', '|---|---|---|---|');
  for (const l of compared) {
    const lost = lossReasons(main, l, items);
    out.push(`| Relevance ${l.relevanceThreshold}, signal ${l.minSignal} | ${percent(lost.relevance)} | ${percent(lost.signal)} | ${percent(lost.kind)} |`);
  }

  out.push('', "## Criteria in English and in the posts' language", '', 'Jev asked again about the same posts in the same batches. "stored" is the answer from the run, "written" the new answer to the criteria as the project has them.');
  const arms = ARMS.filter((arm) => items.every((i) => i.arms[arm]));
  if (arms.includes('translated')) out.push('', '"translated" is "english" with the posts in English too, so the difference between the two is what the language of the posts costs.');
  const points = (v: number) => (Number.isNaN(v) ? 'n/a' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}`);
  const difference = (other: Arm, metric: (arm: Arm) => Metric): string => range(measured((i) => metric('english')(i) - metric(other)(i)), points);
  for (const l of compared) {
    out.push('', `| Relevance ${l.relevanceThreshold}, signal ${l.minSignal} | Missed | Irrelevant among the kept | Ranking |`, '|---|---|---|---|');
    for (const arm of arms) out.push(`| ${arm} | ${range(measured(missed(arm, l)))} | ${range(measured(irrelevantShare(arm, l)))} | ${range(measured(ranking(arm)))} |`);
    for (const o of ['own', 'translated'] as const) {
      if (arms.includes(o)) out.push(`| english minus ${o}, points | ${difference(o, (a) => missed(a, l))} | ${difference(o, (a) => irrelevantShare(a, l))} | ${difference(o, ranking)} |`);
    }
  }

  const projects = [...new Set(population.map((p) => p.projectId))];
  const parts: [string, (j: JudgedSample) => boolean][] = [
    [`Posts Jev read whole (up to ${cutAt} characters)`, (j) => j.post.text.length <= cutAt],
    ['Posts Jev read cut off', (j) => j.post.text.length > cutAt],
    ...(projects.length > 1 ? projects.map((id, i): [string, (j: JudgedSample) => boolean] => [`Project ${String.fromCharCode(65 + i)}`, (j) => j.post.projectId === id]) : []),
  ];
  out.push('', '## Parts of the sample', '', 'At the default thresholds.', '', '| Part | Judged | Relevant | Missed | Irrelevant among the kept | Ranking |', '|---|---|---|---|---|---|');
  for (const [name, isIn] of parts) {
    const part = items.filter(isIn);
    if (part.length === 0) continue;
    const inPart = estimator(part, { draws });
    out.push(`| ${name} | ${part.length} | ${range(inPart(relevantShare))} | ${range(inPart(missed(main, limits)))} | ${range(inPart(irrelevantShare(main, limits)))} | ${range(inPart(ranking(main)))} |`);
  }
  return `${out.join('\n')}\n`;
}
