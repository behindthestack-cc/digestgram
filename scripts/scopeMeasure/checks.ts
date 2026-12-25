/**
 * Every replayed check as one line: what the estimate was given, the true numbers, what it said. The
 * tables are counted from these lines, so a changed way of counting is worked out again from the file
 * (`reread`), without drawing a sample anew. No post ids and no texts.
 */
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';
import type { KnownPosts } from '../../src/server/scopeCheck/estimate.js';
import { estimateStages, type StageGroup } from '../../src/server/scopeCheck/secondStage.js';
import { withPoint } from './replay.js';
import type { LowYes, ReplayReport, ReplayRow } from './run.js';
import { tally, type Seen } from './summary.js';
import type { Truth, Unread, Way } from './world.js';

export interface Given {
  selected: StageGroup;
  leftOut: StageGroup;
  /** Left out where the check asked every left-out post: then nothing is known that the sample didn’t hold. */
  known?: KnownPosts;
  again: boolean;
}

export interface Line {
  selection: string;
  /** With the posts under 0.05 that nobody read taken as drawn, or as none. */
  unread: Unread;
  way: 'real' | Way;
  target: number | null;
  /** 'put in' and the two changed readings are made from the check of the same seed; 'first' is the one with the seed of the first real try. */
  kind: 'check' | 'put in' | 'one fewer selected' | 'one more left out' | 'first';
  seed: number;
  /** The made world, or the made set of posts, this check is of. */
  variant: number;
  /** 0, or which larger sample after the first. */
  larger: number;
  given: Given;
  truth: Truth;
  got: Seen;
  stopped: boolean;
  /** The check's own sample holds a "yes" of the second model under 0.05. */
  low: boolean;
}

/** What a line keeps of an estimate. */
export const seen = ({ state, selected, leftOut, share, results }: Seen): Seen => ({
  state,
  selected: { low: selected.low, high: selected.high },
  leftOut: { low: leftOut.low, high: leftOut.high },
  share: share && { low: share.low, high: share.high },
  results,
});

const percent = (n: number, of: number) => Math.round((1000 * n) / of) / 10;
const ofSeed = (lines: Line[]) => new Map(lines.map((l) => [l.seed, l]));

/** What one row of the tables says, from the lines of that row. */
export function rowOf(lines: Line[], withLarger: boolean): Pick<ReplayRow, keyof ReturnType<ReturnType<typeof tally>['row']> | 'larger' | 'stopped'> {
  const firsts = lines.filter((l) => l.kind === 'check' && l.larger === 0);
  const count = tally();
  firsts.forEach((l) => count.add(l.got, l.truth));
  const stopped = percent(firsts.filter((l) => l.stopped).length, firsts.length);
  if (!withLarger) return { ...count.row(), larger: null, stopped };

  const later = lines.filter((l) => l.kind === 'check' && l.larger > 0);
  const last = ofSeed(firsts);
  for (const l of later) if (l.larger > last.get(l.seed)!.larger) last.set(l.seed, l);
  const taken = tally();
  firsts.forEach((f) => taken.add(last.get(f.seed)!.got, f.truth));
  return {
    ...count.row(),
    larger: {
      ...taken.row(),
      offered: percent(new Set(later.map((l) => l.seed)).size, firsts.length),
      samples: later.length / firsts.length,
      stopped: percent(new Set(later.filter((l) => l.stopped).map((l) => l.seed)).size, firsts.length),
    },
    stopped,
  };
}

/** Results and ranges of the replays with, without and with a made "yes" under 0.05. */
export function lowYesOf(label: string, unread: Unread, lines: Line[]): LowYes[] {
  const middle = (list: number[]) => (list.length ? list.sort((a, b) => a - b)[Math.floor(list.length / 2)]! : null);
  const firsts = lines.filter((l) => l.larger === 0);
  const held = {
    no: firsts.filter((l) => l.kind === 'check' && !l.low),
    yes: firsts.filter((l) => l.kind === 'check' && l.low),
    'put in': firsts.filter((l) => l.kind === 'put in'),
  };
  return (['no', 'yes', 'put in'] as const).flatMap((which) => {
    const count = tally();
    held[which].forEach((l) => count.add(l.got, l.truth));
    const shares = held[which].flatMap((l) => (l.got.share ? [l.got.share] : []));
    return held[which].length ? [{ label, unread, held: which, row: count.row(), low: middle(shares.map((s) => s.low)), high: middle(shares.map((s) => s.high)) }] : [];
  });
}

/** How often one changed reading changes the result; null where no changed reading was looked at. */
export function perturbedOf(label: string, lines: Line[]) {
  const changed = lines.filter((l) => l.kind === 'one fewer selected' || l.kind === 'one more left out');
  if (!changed.length) return null;
  const first = ofSeed(lines.filter((l) => l.kind === 'check' && l.larger === 0));
  const differs = (kind: Line['kind']) => changed.filter((l) => l.kind === kind && JSON.stringify(l.got.results) !== JSON.stringify(first.get(l.seed)!.got.results)).length;
  return { label, checks: first.size, oneFewerSelected: percent(differs('one fewer selected'), first.size), oneMoreLeftOut: percent(differs('one more left out'), first.size) };
}

// Lines written before #151 keep what is known also where every left-out post was asked: not for the estimate.
const estimated = ({ selected, leftOut, known, again }: Given): Seen =>
  estimateStages(selected, leftOut, DEFAULT_LIMITS, undefined, leftOut.asked < leftOut.posts ? known : undefined, { again });
const rowKey = (l: Pick<Line, 'selection' | 'unread' | 'way' | 'target'>) => JSON.stringify([l.selection, l.unread, l.way, l.target]);

/**
 * The stored report with the stored checks estimated anew, all of them or those `touches` names. Which
 * samples were drawn and read stays as it was, also where another estimate would have offered another
 * larger sample.
 */
export function reread(report: ReplayReport, lines: Line[], estimate: (given: Given) => Seen = estimated, touches: (line: Line) => boolean = () => true): ReplayReport {
  const rows = new Map<string, Line[]>();
  const firsts = new Map<string, Seen>();
  for (const line of lines) {
    const got = touches(line) ? seen(estimate(line.given)) : line.got;
    if (line.kind === 'first') {
      firsts.set(line.selection, got);
      continue;
    }
    const key = rowKey(line);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key)!.push({ ...line, got });
  }
  const of = (row: ReplayRow) => {
    const list = rows.get(rowKey({ ...row, selection: row.label }));
    if (!list) throw new Error(`The lines hold no check of ${row.label}, ${row.way} ${row.target ?? ''} (${row.unread}).`);
    return list;
  };
  const real = report.rows.filter((r) => r.way === 'real');
  return {
    ...report,
    rows: report.rows.map((r) => ({ ...r, ...rowOf(of(r), r.larger !== null) })),
    lowYes: real.flatMap((r) => lowYesOf(r.label, r.unread, of(r))),
    perturbed: real.flatMap((r) => perturbedOf(r.label, of(r)) ?? []),
    first: report.first.map((f) => {
      const got = firsts.get(f.label)!;
      const m = f.measurement;
      return {
        ...f,
        measurement: withPoint({ ...m, state: got.state, selected: { ...m.selected, ...got.selected }, leftOut: { ...m.leftOut, ...got.leftOut }, share: got.share && { ...got.share, point: null }, results: got.results }),
      };
    }),
  };
}
