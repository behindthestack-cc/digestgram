/** Step "replay": the app's check many times over every selection, answered from the stored answers. */
import { DEFAULT_LIMITS, type ScopeResult } from '../../src/shared/scopeCheck.js';
import { withKept, type Inputs, type Selection } from './inputs.js';
import { lowYesOf, perturbedOf, rowOf, seen, type Line } from './checks.js';
import { measured, replayCheck, type ReplayInput, type Step } from './replay.js';
import type { Prices } from './asking.js';
import type { NamedRow, Row } from './summary.js';
import { chance, fullAnswers, LOW, truthOf, variant, type GroupOf, type Matching, type Probabilities, type Truth, type Unread, type Way } from './world.js';

/** Which of the unread posts under 0.05 match differs between so many made worlds. */
const WORLDS = 5;
/** A share is made several times, with another set of posts, so that one lucky choice doesn't decide. */
const VARIANTS = 10;
export const SHARES = [0.25, 0.5, 0.7, 0.8, 0.9, 0.95];
const LARGER_AT_MOST = 8;

export interface ReplayRow extends NamedRow {
  /** 'real': the selection as it is. The others are made from the same answers. */
  way: 'real' | Way;
  target: number | null;
  unread: Unread;
  truth: { selected: number; leftOut: number; share: number | null; result: ScopeResult };
  /** The user who takes the larger sample until the app is sure; only for some rows. */
  larger: (Row & { offered: number; samples: number; stopped: number }) | null;
  /** Per hundred: the reading of the check stopped at the limit of the cost. */
  stopped: number;
}

/** The replays of one selection by whether the check's own sample held a "yes" of the second model under 0.05. */
export interface LowYes {
  label: string;
  unread: Unread;
  /** 'put in': of the replays without one, with the "yes" put in the place of a post it read there. */
  held: 'yes' | 'no' | 'put in';
  row: Row;
  /** The middle one of the lower and of the upper ends of the share. */
  low: number | null;
  high: number | null;
}

export interface Perturbed {
  checks: number;
  /** Per hundred: the result changes with one "yes" fewer among the selected, or one more among the left out. */
  oneFewerSelected: number;
  oneMoreLeftOut: number;
}

export interface ReplayReport {
  seeds: number;
  rows: ReplayRow[];
  /** Shares that couldn't be made, by selection. */
  unreached: { label: string; way: Way; target: number; unread: Unread }[];
  perturbed: (Perturbed & { label: string })[];
  lowYes: LowYes[];
  /** The check with the seed of the first real one. */
  first: { label: string; measurement: Step['measurement']; truth: Truth }[];
}

export interface Answered {
  probabilities: Probabilities;
  verdicts: Matching;
  words: string[];
  /** The posts under 0.05 that were drawn at random, and the group each post's share is counted in. */
  random: Set<number>;
  groupOf: GroupOf;
  /** What a person says matches under 0.05. The truth counts them; the replay answers only as the model did. */
  hand: Set<number>;
  /** The draw or the person found more than the rule allows: the made shares are also worked out without the band. */
  extra: boolean;
  jevUsdPerPost: number;
  wordsUsd: number;
  /** What each full request of the second model was billed, for one post of it. */
  readingUsdPerPost: number[];
}

function inputFor(a: Answered, prices: Prices, question: string, collectionId: string, posts: Selection['posts'], matching: Matching): ReplayInput {
  return {
    posts,
    collectionId,
    question,
    columns: [],
    limits: DEFAULT_LIMITS,
    words: a.words,
    prices,
    charged: { words: a.wordsUsd, jev: (n) => n * a.jevUsdPerPost, reading: (ids) => ids.length * a.readingUsdPerPost[Math.floor(chance('billed', ...ids) * a.readingUsdPerPost.length)]! },
    probability: (id) => a.probabilities.get(id) ?? null,
    verdict: (id) => matching.get(id)!,
  };
}

const keptOf = (posts: Selection['posts']) => new Set(posts.filter((p) => p.jev?.keep === true).map((p) => p.postId));

/** The larger samples after a first check, while the app offers one and isn't sure. */
async function takeLarger(input: ReplayInput, seed: number, first: Step): Promise<Step[]> {
  const samples: Step[] = [];
  let last = first;
  while (last.larger && samples.length < LARGER_AT_MOST) {
    last = await replayCheck(input, seed, last.larger, last, { offer: true });
    samples.push(last);
  }
  return samples;
}

const under = (r: Step['rows'][number]) => r.place !== null && r.reader !== null && r.probability !== null && r.probability < LOW;

/** The check with one reading of its sample changed; null when there is none of that kind. */
function changedCheck(step: Step, stratum: 'selected' | 'left_out', from: boolean, which: (r: Step['rows'][number]) => boolean = () => true) {
  const at = step.rows.findIndex((r) => r.stratum === stratum && r.place !== null && r.reader === from && which(r));
  if (at < 0) return null;
  const rows = step.rows.map((r, i) => (i === at ? { ...r, reader: !from } : r));
  const groups = { selected: step.measurement.selected.posts, leftOut: step.measurement.leftOut.posts };
  const { counts, measurement } = measured(DEFAULT_LIMITS, groups, step, rows, step.found, step.again);
  return { given: counts, measurement };
}

export const flipped = (...args: Parameters<typeof changedCheck>): Step['measurement'] | null => changedCheck(...args)?.measurement ?? null;

export interface RunOptions {
  seeds: number;
  /** The selection that gets the rows by share in every way, its own paragraph and the changed readings. */
  main: string;
  log?: (text: string) => void;
  /** The seed of the first replay. */
  firstSeed?: number;
  /** Takes each replayed check as it is done. */
  write?: (line: Line) => void;
}

const empty = (seeds: number): ReplayReport => ({ seeds, rows: [], unreached: [], perturbed: [], lowYes: [], first: [] });

/** The parts of the replays put together, in the order of the whole. */
export const merged = (parts: { at: number; report: ReplayReport }[][], seeds: number): ReplayReport =>
  parts
    .flat()
    .sort((a, b) => a.at - b.at)
    .reduce((all, { report }) => {
      all.rows.push(...report.rows);
      all.unreached.push(...report.unreached);
      all.perturbed.push(...report.perturbed);
      all.lowYes.push(...report.lowYes);
      all.first.push(...report.first);
      return all;
    }, empty(seeds));

/**
 * The replays as tasks of their own, so that several processes can share them: `part` of `of` takes
 * every `of`th one.
 */
export async function runReplay(inputs: Inputs, q1: Answered, q2: Answered, prices: Prices, options: RunOptions, part = 0, of = 1): Promise<{ at: number; report: ReplayReport }[]> {
  const tasks: ((out: ReplayReport) => Promise<void>)[] = [];
  const firstSeed = options.firstSeed ?? 1;
  const seeds = Array.from({ length: options.seeds }, (_, i) => firstSeed + i);
  /** The lines of one task, written as they are made. */
  const lines = () => {
    const list: Line[] = [];
    const add = (of: Pick<Line, 'selection' | 'unread' | 'way' | 'target' | 'kind' | 'seed' | 'variant' | 'larger' | 'truth'>, check: { given: Line['given']; measurement: Step['measurement']; stopped?: boolean }, low = false) => {
      const line: Line = { ...of, given: check.given, got: seen(check.measurement), stopped: check.stopped ?? false, low };
      list.push(line);
      options.write?.(line);
    };
    return { list, add };
  };
  const cases = [
    ...inputs.selections.map((s) => ({ ...s, answers: q1, question: inputs.plan.question.question, collectionId: inputs.collectionId, ids: [...inputs.past.keys()], made: true })),
    { label: inputs.small.label, posts: inputs.small.posts, answers: q2, question: inputs.plan.question2.question, collectionId: inputs.small.collectionId, ids: [...inputs.small.past.keys()], made: false },
  ];
  for (const c of cases) {
    const kept = keptOf(c.posts);
    const { probabilities, verdicts, random, groupOf, hand } = c.answers;
    const lowFound = [...verdicts].find(([id, yes]) => yes && (probabilities.get(id) ?? 1) < LOW)?.[0];
    /** What the second model says, or would: the replay answers from this. */
    const answers = (unread: Unread, world: number) => fullAnswers(probabilities, verdicts, world, unread, random, groupOf, hand);
    const worlds = (unread: Unread) => Array.from({ length: unread === 'drawn' ? WORLDS : 1 }, (_, w) => answers(unread, w + 1));
    /** The truth: with the band also what the person found there, which the model may never have said. */
    const trueOf = (model: Matching, unread: Unread): Matching => (unread === 'drawn' ? new Map([...model, ...[...hand].map((id) => [id, true] as const)]) : model);
    const input = (posts: Selection['posts'], matching: Matching) => inputFor(c.answers, prices, c.question, c.collectionId, posts, matching);

    for (const unread of ['drawn', 'none'] as const) {
      tasks.push((out) => asItIs(out, unread));
    }
    async function asItIs(out: ReplayReport, unread: Unread) {
      const matchings = worlds(unread);
      const truths = matchings.map((m) => truthOf(kept, c.ids, trueOf(m, unread), DEFAULT_LIMITS));
      const { list, add } = lines();
      for (const seed of seeds) {
        const w = seed % matchings.length;
        const at = { selection: c.label, unread, way: 'real' as const, target: null, seed, variant: w, larger: 0, truth: truths[w]! };
        const step = await replayCheck(input(c.posts, matchings[w]!), seed, undefined, undefined, { offer: unread === 'drawn' });
        const holds = step.rows.some((r) => under(r) && r.reader === true);
        add({ ...at, kind: 'check' }, step, holds);
        // Where the second model really said "yes" to such a post, the check that would have read it.
        if (!holds && lowFound !== undefined) {
          const withIt = changedCheck(step, kept.has(lowFound) ? 'selected' : 'left_out', false, under);
          if (withIt) add({ ...at, kind: 'put in' }, withIt);
        }
        if (unread === 'drawn') {
          (await takeLarger(input(c.posts, matchings[w]!), seed, step)).forEach((larger, i) => add({ ...at, kind: 'check', larger: i + 1 }, larger));
        }
        if (unread === 'drawn' && c.label === options.main) {
          const fewer = changedCheck(step, 'selected', true);
          const more = changedCheck(step, 'left_out', false);
          if (fewer) add({ ...at, kind: 'one fewer selected' }, fewer);
          if (more) add({ ...at, kind: 'one more left out' }, more);
        }
      }
      const t = truths[0]!;
      out.rows.push({ label: c.label, way: 'real', target: null, unread, truth: t, truthShare: t.share, ...rowOf(list, unread === 'drawn') });
      out.lowYes.push(...lowYesOf(c.label, unread, list));
      const perturbed = perturbedOf(c.label, list);
      if (perturbed) out.perturbed.push(perturbed);
      options.log?.(`${c.label}: as it is (${unread}), done`);
    }
    if (!c.made) continue;

    const model = answers('drawn', 1);
    tasks.push(async (out) => {
      const seed = inputs.plan.question.seed;
      const step = await replayCheck(input(c.posts, model), seed);
      const truth = truthOf(kept, c.ids, trueOf(model, 'drawn'), DEFAULT_LIMITS);
      lines().add({ selection: c.label, unread: 'drawn', way: 'real', target: null, kind: 'first', seed, variant: 1, larger: 0, truth }, step);
      out.first.push({ label: c.label, measurement: step.measurement, truth });
    });

    const ways: Way[] = c.label === options.main ? ['move', 'move_low', 'leave'] : ['move'];
    const both = c.label === options.main && c.answers.extra;
    for (const unread of both ? (['drawn', 'none'] as const) : (['drawn'] as const)) {
      const said = answers(unread, 1);
      const matching = trueOf(said, unread);
      const from = { posts: c.ids, kept, matching, probabilities };
      for (const way of unread === 'none' ? (['move'] as const) : ways) {
        for (const target of SHARES) {
          tasks.push(async (out) => {
            const variants = Array.from({ length: VARIANTS }, (_, v) => {
              const made = variant(from, target, v + 1 + Math.floor(1000 * chance('target', target)), way);
              if (!made) return null;
              const here = new Set(made.posts);
              const posts = withKept(c.posts.filter((p) => here.has(p.postId) || !probabilities.has(p.postId)), made.kept);
              return { posts, truth: truthOf(made.kept, made.posts, matching, DEFAULT_LIMITS) };
            });
            if (variants[0] === null) return void out.unreached.push({ label: c.label, way, target, unread });
            const { list, add } = lines();
            for (const seed of seeds) {
              const v = variants[seed % VARIANTS]!;
              add({ selection: c.label, unread, way, target, kind: 'check', seed, variant: seed % VARIANTS, larger: 0, truth: v.truth }, await replayCheck(input(v.posts, said), seed));
            }
            const t = variants[0]!.truth;
            out.rows.push({ label: c.label, way, target, unread, truth: t, truthShare: t.share, ...rowOf(list, false) });
            options.log?.(`${c.label}: ${way} ${target} (${unread}), done`);
          });
        }
      }
    }
  }
  const done: { at: number; report: ReplayReport }[] = [];
  for (const [at, task] of tasks.entries()) {
    if (at % of !== part) continue;
    const report = empty(options.seeds);
    await task(report);
    done.push({ at, report });
  }
  return done;
}
