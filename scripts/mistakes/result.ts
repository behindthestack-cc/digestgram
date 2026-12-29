/** What a mistake run finds, and how two runs are read against each other (#242). */
import fs from 'node:fs';

export type Status = 'noticed' | 'timeout' | 'error' | 'notNoticed' | 'notReached';

export interface Mistake {
  file: string;
  line: number;
  column: number;
  kind: string;
  was: string;
  now: string;
  /** The line it is on and its neighbours, trimmed: how a later run finds it again after code has moved. */
  lineText: string;
  before: string;
  after: string;
  status: Status;
  /** Indexes into `tests` of those that noticed it. A timeout or an error names none. */
  tests: number[];
  testFiles: string[];
}

export interface Result {
  format: 1;
  module: string;
  commit: string;
  startedAt: string;
  finishedAt: string;
  seconds: number;
  sources: string[];
  /** Only some source files of the module were asked for. */
  partial: boolean;
  kinds: string[];
  parts: { part: number; seconds: number; testFiles: string[] }[];
  tests: { file: string; name: string }[];
  mistakes: Mistake[];
}

export const isNoticed = (m: Mistake) => m.status === 'noticed' || m.status === 'timeout' || m.status === 'error';

/** Reads a result and refuses one that says nothing, with a sentence that says why. */
export function readResult(file: string): Result {
  let r: Result;
  try {
    r = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Broken result: ${file} can't be read (${(err as Error).message}).`);
  }
  if (r?.format !== 1 || !Array.isArray(r.mistakes) || !Array.isArray(r.tests)) throw new Error(`Broken result: ${file} is not a result of a mistake run.`);
  if (r.mistakes.length === 0) throw new Error(`Empty result: ${file} holds no mistake.`);
  if (r.tests.length === 0) throw new Error(`Empty result: no test ran in ${file}.`);
  return r;
}

export const counts = (r: Result) => {
  const of = (s: Status) => r.mistakes.filter((m) => m.status === s).length;
  return { all: r.mistakes.length, noticed: r.mistakes.filter(isNoticed).length, notNoticed: of('notNoticed'), notReached: of('notReached'), timeouts: of('timeout'), errors: of('error') };
};

export function summary(r: Result): string {
  const c = counts(r);
  return `${r.module} at ${r.commit.slice(0, 8)}: ${c.all} mistakes, ${c.noticed} noticed (${c.timeouts} by timeout, ${c.errors} by error), ${c.notNoticed + c.notReached} not noticed (${c.notReached} no test reaches). ${r.tests.length} tests, ${Math.round(r.seconds / 60)} min.`;
}

export const place = (m: Mistake) => `${m.file}:${m.line} ${m.kind} \`${m.was}\` -> \`${m.now}\``;
export const testName = (t: { file: string; name: string }) => `${t.file} > ${t.name}`;

/** Tests by what they notice by name: those with exactly the same set, those with none, and the rest. */
export function groups(r: Result) {
  const noticed = r.tests.map((): number[] => []);
  r.mistakes.forEach((m, i) => m.tests.forEach((t) => noticed[t]?.push(i)));
  const bySet = new Map<string, number[]>();
  const notJudged: number[] = [];
  noticed.forEach((set, t) => {
    if (set.length === 0) return notJudged.push(t);
    const key = set.join(',');
    bySet.set(key, [...(bySet.get(key) ?? []), t]);
  });
  const same = [...bySet].filter(([, tests]) => tests.length > 1).map(([key, tests]) => ({ mistakes: key.split(',').length, tests }));
  const rest = r.tests.length - notJudged.length - same.reduce((n, g) => n + g.tests.length, 0);
  return { same, notJudged, rest };
}

/**
 * Pairs each mistake of the first result with one of the second: in the same file between the same lines, then in
 * the same file on the same line, then anywhere on the same line (moved code). What finds no partner is returned too.
 */
export function match(first: Mistake[], second: Mistake[]) {
  const what = (m: Mistake) => [m.kind, m.now, m.lineText].join('\n');
  const passes = [
    (m: Mistake) => [m.file, m.before, m.after, what(m)].join('\n'),
    (m: Mistake) => [m.file, what(m)].join('\n'),
    what,
  ];
  const pairs = new Map<Mistake, Mistake>();
  const taken = new Set<Mistake>();
  for (const keyOf of passes) {
    const open = new Map<string, Mistake[]>();
    for (const m of second) if (!taken.has(m)) open.set(keyOf(m), [...(open.get(keyOf(m)) ?? []), m]);
    for (const m of first) {
      if (pairs.has(m)) continue;
      const partner = open.get(keyOf(m))?.shift();
      if (partner) {
        pairs.set(m, partner);
        taken.add(partner);
      }
    }
  }
  return { pairs, unmatched: first.filter((m) => !pairs.has(m)) };
}
