/** Step "replay": the app's check many times over every selection, answered from the stored answers. */
import { DEFAULT_LIMITS, type ScopeResult } from '../../src/shared/scopeCheck.js';
import { withKept, type Inputs, type Selection } from './inputs.js';
import { measured, replayCheck, type ReplayInput, type Step } from './replay.js';
import type { Prices } from './asking.js';
import { tally, type NamedRow, type Row, type Seen } from './summary.js';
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

/** The first check, and after it the larger samples while the app offers one and isn't sure. */
function takeLarger(input: ReplayInput, seed: number, first: Step): { last: Step; samples: number; stopped: boolean } {
  let last = first;
  let stopped = false;
  let samples = 0;
  while (last.larger && samples < LARGER_AT_MOST) {
    last = replayCheck(input, seed, last.larger, last, { offer: true });
    samples++;
    stopped ||= last.stopped;
  }
  return { last, samples, stopped };
}

const under = (r: Step['rows'][number]) => r.place !== null && r.reader !== null && r.probability !== null && r.probability < LOW;

/** The check with one reading of its sample changed; null when there is none of that kind. */
export function flipped(step: Step, stratum: 'selected' | 'left_out', from: boolean, which: (r: Step['rows'][number]) => boolean = () => true): Step['measurement'] | null {
  const at = step.rows.findIndex((r) => r.stratum === stratum && r.place !== null && r.reader === from && which(r));
  if (at < 0) return null;
  const rows = step.rows.map((r, i) => (i === at ? { ...r, reader: !from } : r));
  const groups = { selected: step.measurement.selected.posts, leftOut: step.measurement.leftOut.posts };
  return measured(DEFAULT_LIMITS, groups, step, rows, step.found, step.again).measurement;
}

/** Results and ranges of the replays with, without and with a made "yes" under 0.05. */
function lowYesTally() {
  const held = { yes: tally(), no: tally(), 'put in': tally() };
  const ends: Record<keyof typeof held, { low: number[]; high: number[] }> = { yes: { low: [], high: [] }, no: { low: [], high: [] }, 'put in': { low: [], high: [] } };
  const middle = (list: number[]) => (list.length ? list.sort((a, b) => a - b)[Math.floor(list.length / 2)]! : null);
  return {
    add(which: keyof typeof held, seen: Seen, truth: Truth) {
      held[which].add(seen, truth);
      if (seen.share) (ends[which].low.push(seen.share.low), ends[which].high.push(seen.share.high));
    },
    rows: (label: string, unread: Unread): LowYes[] =>
      (['no', 'yes', 'put in'] as const).map((which) => ({ label, unread, held: which, row: held[which].row(), low: middle(ends[which].low), high: middle(ends[which].high) })).filter((r) => r.row.checks > 0),
  };
}

export interface RunOptions {
  seeds: number;
  /** The selection that gets the rows by share in every way, its own paragraph and the changed readings. */
  main: string;
  log?: (text: string) => void;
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
export function runReplay(inputs: Inputs, q1: Answered, q2: Answered, prices: Prices, options: RunOptions, part = 0, of = 1): { at: number; report: ReplayReport }[] {
  const tasks: ((out: ReplayReport) => void)[] = [];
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
    function asItIs(out: ReplayReport, unread: Unread) {
      const matchings = worlds(unread);
      const truths = matchings.map((m) => truthOf(kept, c.ids, trueOf(m, unread), DEFAULT_LIMITS));
      const first = tally();
      const lowYes = lowYesTally();
      const last = tally();
      let offered = 0;
      let samples = 0;
      const stopped = { first: 0, larger: 0 };
      const changed = { checks: 0, oneFewerSelected: 0, oneMoreLeftOut: 0 };
      for (let seed = 1; seed <= options.seeds; seed++) {
        const w = seed % matchings.length;
        const step = replayCheck(input(c.posts, matchings[w]!), seed, undefined, undefined, { offer: unread === 'drawn' });
        first.add(step.measurement, truths[w]!);
        stopped.first += Number(step.stopped);
        const holds = step.rows.some((r) => under(r) && r.reader === true);
        lowYes.add(holds ? 'yes' : 'no', step.measurement, truths[w]!);
        // Where the second model really said "yes" to such a post, the check that would have read it.
        if (!holds && lowFound !== undefined) {
          const withIt = flipped(step, kept.has(lowFound) ? 'selected' : 'left_out', false, under);
          if (withIt) lowYes.add('put in', withIt, truths[w]!);
        }
        if (unread === 'drawn') {
          if (step.larger) offered++;
          const taken = takeLarger(input(c.posts, matchings[w]!), seed, step);
          samples += taken.samples;
          stopped.larger += Number(taken.stopped);
          last.add(taken.last.measurement, truths[w]!);
        }
        if (unread === 'drawn' && c.label === options.main) {
          changed.checks++;
          const same = (m: Seen | null) => m === null || JSON.stringify(m.results) === JSON.stringify(step.measurement.results);
          changed.oneFewerSelected += Number(!same(flipped(step, 'selected', true)));
          changed.oneMoreLeftOut += Number(!same(flipped(step, 'left_out', false)));
        }
      }
      const per = (n: number) => Math.round((1000 * n) / options.seeds) / 10;
      const t = truths[0]!;
      out.rows.push({
        label: c.label,
        way: 'real',
        target: null,
        unread,
        truth: t,
        truthShare: t.share,
        ...first.row(),
        larger: unread === 'drawn' ? { ...last.row(), offered: per(offered), samples: samples / options.seeds, stopped: per(stopped.larger) } : null,
        stopped: per(stopped.first),
      });
      out.lowYes.push(...lowYes.rows(c.label, unread));
      if (changed.checks) {
        out.perturbed.push({ label: c.label, checks: changed.checks, oneFewerSelected: per(changed.oneFewerSelected), oneMoreLeftOut: per(changed.oneMoreLeftOut) });
      }
      options.log?.(`${c.label}: as it is (${unread}), done`);
    }
    if (!c.made) continue;

    const model = answers('drawn', 1);
    tasks.push((out) => {
      const seed = inputs.plan.question.seed;
      out.first.push({ label: c.label, measurement: replayCheck(input(c.posts, model), seed).measurement, truth: truthOf(kept, c.ids, trueOf(model, 'drawn'), DEFAULT_LIMITS) });
    });

    const ways: Way[] = c.label === options.main ? ['move', 'move_low', 'leave'] : ['move'];
    const both = c.label === options.main && c.answers.extra;
    for (const unread of both ? (['drawn', 'none'] as const) : (['drawn'] as const)) {
      const said = answers(unread, 1);
      const matching = trueOf(said, unread);
      const from = { posts: c.ids, kept, matching, probabilities };
      for (const way of unread === 'none' ? (['move'] as const) : ways) {
        for (const target of SHARES) {
          tasks.push((out) => {
            const variants = Array.from({ length: VARIANTS }, (_, v) => {
              const made = variant(from, target, v + 1 + Math.floor(1000 * chance('target', target)), way);
              if (!made) return null;
              const here = new Set(made.posts);
              const posts = withKept(c.posts.filter((p) => here.has(p.postId) || !probabilities.has(p.postId)), made.kept);
              return { posts, truth: truthOf(made.kept, made.posts, matching, DEFAULT_LIMITS) };
            });
            if (variants[0] === null) return void out.unreached.push({ label: c.label, way, target, unread });
            const count = tally();
            let stopped = 0;
            for (let seed = 1; seed <= options.seeds; seed++) {
              const v = variants[seed % VARIANTS]!;
              const step = replayCheck(input(v.posts, said), seed);
              count.add(step.measurement, v.truth);
              stopped += Number(step.stopped);
            }
            const t = variants[0]!.truth;
            out.rows.push({ label: c.label, way, target, unread, truth: t, truthShare: t.share, ...count.row(), larger: null, stopped: Math.round((1000 * stopped) / options.seeds) / 10 });
            options.log?.(`${c.label}: ${way} ${target} (${unread}), done`);
          });
        }
      }
    }
  }
  return tasks.flatMap((task, at) => {
    if (at % of !== part) return [];
    const report = empty(options.seeds);
    task(report);
    return [{ at, report }];
  });
}
