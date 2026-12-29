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
  /**
   * Indexes of tests that may have noticed it, too: a timeout or a broken setup of their file kept the run from naming
   * any. Missing in results of before this was recorded, as is `count` below.
   */
  unnamed?: number[];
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
  /** `count`: how many tests bear this name in this file. They can't be told apart. */
  tests: { file: string; name: string; count?: number }[];
  mistakes: Mistake[];
  /** Tests that were red once without any mistake, and green when run again. */
  redOnce?: string[];
  /** Tests that noticed something and were red alone without any mistake; not every test was tried, see `alone.ts`. */
  redAlone?: string[];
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
  return `${r.module} at ${r.commit.slice(0, 8)}: ${c.all} mistakes, ${c.noticed} noticed (${c.timeouts} by timeout, ${c.errors} by error), ${c.notNoticed + c.notReached} not noticed (${c.notReached} no test reaches). ${r.tests.length} tests, ${Math.round(r.seconds / 60)} min.${r.redOnce ? `\nRed once without any mistake, green when run again: ${r.redOnce.join('; ')}` : ''}${r.redAlone ? `\nRed alone without any mistake, so their red counts only where their whole file is red with it: ${r.redAlone.join('; ')}` : ''}`;
}

export const place = (m: Pick<Mistake, 'file' | 'line' | 'kind' | 'was' | 'now'>) => `${m.file}:${m.line} ${m.kind} \`${m.was}\` -> \`${m.now}\``;
export const testName = (t: { file: string; name: string }) => `${t.file} > ${t.name}`;
/** Whether the result knows what no test is named for, and how many tests bear one name. */
export const isComplete = (r: Result) => r.mistakes.every((m) => m.unnamed) && r.tests.every((t) => t.count);

/**
 * Tests by what they notice by name: those with exactly the same set, those with none, and the rest. Tests that differ
 * in the mistakes they may have noticed without being named are not the same.
 */
export function groups(r: Result) {
  const sets = r.tests.map(() => ({ named: [] as number[], unnamed: [] as number[] }));
  r.mistakes.forEach((m, i) => {
    for (const t of m.tests) sets[t]!.named.push(i);
    for (const t of m.unnamed ?? []) sets[t]!.unnamed.push(i);
  });
  const bySet = new Map<string, number[]>();
  const notJudged: { test: number; unnamed: number }[] = [];
  sets.forEach(({ named, unnamed }, t) => {
    if (named.length === 0) return notJudged.push({ test: t, unnamed: unnamed.length });
    const key = `${named}|${unnamed}`;
    bySet.set(key, [...(bySet.get(key) ?? []), t]);
  });
  const same = [...bySet.values()].filter((tests) => tests.length > 1).map((tests) => ({ mistakes: sets[tests[0]!]!.named.length, unnamed: sets[tests[0]!]!.unnamed.length, tests }));
  const rest = r.tests.length - notJudged.length - same.reduce((n, g) => n + g.tests.length, 0);
  return { same, notJudged, rest };
}

function grouped(list: Mistake[], keyOf: (m: Mistake) => string) {
  const out = new Map<string, Mistake[]>();
  for (const m of list) out.set(keyOf(m), [...(out.get(keyOf(m)) ?? []), m]);
  return out;
}

/**
 * Pairs each mistake of the first result with one of the second: in the same file between the same lines, then on the
 * same line of the same file, then in another file (`moved`). A line that stands there several times could be a
 * stranger, so it is paired only within its file, between the same lines, and when none was added or removed.
 */
export function match(first: Mistake[], second: Mistake[]) {
  const what = (m: Mistake) => [m.kind, m.now, m.lineText].join('\n');
  const inFile = (m: Mistake) => [m.file, what(m)].join('\n');
  const between = (m: Mistake) => [what(m), m.before, m.after].join('\n');
  const pairs = new Map<Mistake, Mistake>();
  const taken = new Set<Mistake>();
  const pair = (from: Mistake[], to: Mistake[], keyOf: (m: Mistake) => string, most: number) => {
    const made: Mistake[] = [];
    const partners = grouped(to, keyOf);
    for (const [key, mine] of grouped(from, keyOf)) {
      const theirs = partners.get(key) ?? [];
      if (mine.length !== theirs.length || mine.length > most) continue;
      mine.forEach((m, i) => {
        if (pairs.has(m) || taken.has(theirs[i]!)) return;
        pairs.set(m, theirs[i]!);
        taken.add(theirs[i]!);
        made.push(m);
      });
    }
    return made;
  };
  const open = () => [first.filter((m) => !pairs.has(m)), second.filter((m) => !taken.has(m))] as const;
  pair(first, second, (m) => `${m.file}\n${between(m)}`, Infinity);
  pair(...open(), inFile, 1);
  const moved = [...pair(first, second, between, 1), ...pair(first, second, what, 1)];
  const [unmatched, added] = open();
  return { pairs, moved, unmatched, added };
}
