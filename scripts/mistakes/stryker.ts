/**
 * The Stryker set-up of this repo (#242), for a run on GitHub (`ci.ts`) and for `new-tests` on this machine (#251):
 * which mistakes there are, Stryker's settings and how its report is read.
 */
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Instrumenter } from '@stryker-mutator/instrumenter';
import type { Vitest } from 'vitest/node';
import { keyOf, type Place } from './pickPlugin.js';
import type { Mistake, Result, Status } from './result.js';

export type Planned = Omit<Mistake, 'status' | 'tests' | 'testFiles'> & { key: string };

/** A line gets the first of these kinds that it has. Mistakes in texts and object literals are in no run. */
export const ORDER = [
  'EqualityOperator',
  'LogicalOperator',
  'ConditionalExpression',
  'BooleanLiteral',
  'ArithmeticOperator',
  'UnaryOperator',
  'UpdateOperator',
  'AssignmentOperator',
  'MethodExpression',
  'OptionalChaining',
  'Regex',
  'ArrowFunction',
  'BlockStatement',
  'ArrayDeclaration',
];
/** Stryker's other kinds: no line gets one of them. */
const OTHERS = ['BitwiseOperator', 'EmptyExpression', 'ObjectLiteral', 'StringLiteral'];
/** `comments` is small enough for every kind; the others get comparisons and and/or (ticket #242). */
export const kindsOf = (module: string) => (module === 'comments' ? ORDER : ORDER.slice(0, 2));

/** `usable`: which of Stryker's mistakes a line may get; a run on GitHub takes all. */
export async function mistakesIn(sources: string[], kinds: string[], usable: (m: Place) => boolean = () => true): Promise<Planned[]> {
  const quiet = () => {};
  const logger = { trace: quiet, debug: quiet, info: quiet, warn: quiet, error: quiet, fatal: quiet, isTraceEnabled: () => false, isDebugEnabled: () => false, isInfoEnabled: () => false, isWarnEnabled: () => false, isErrorEnabled: () => false, isFatalEnabled: () => false };
  const files = sources.map((name) => ({ name: path.resolve(name), mutate: true, content: fs.readFileSync(name, 'utf8') }));
  const { mutants } = await new Instrumenter(logger).instrument(files, { plugins: null, excludedMutations: [], ignorers: [], legacyDecorators: false });
  const best = new Map<string, Place>();
  const rank = (m: Place) => kinds.indexOf(m.mutatorName);
  for (const m of mutants as readonly Place[]) {
    if (rank(m) < 0 || !usable(m)) continue;
    const line = `${m.fileName}:${m.location.start.line}`;
    const held = best.get(line);
    if (!held || rank(m) < rank(held) || (rank(m) === rank(held) && m.location.start.column < held.location.start.column)) best.set(line, m);
  }
  const cut = (text: string) => (text.length > 80 ? `${text.slice(0, 77)}...` : text);
  return [...best.values()]
    .map((m) => {
      const file = path.relative('.', m.fileName);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      const { start, end } = m.location;
      const from = lines[start.line] ?? '';
      const was = start.line === end.line ? from.slice(start.column, end.column) : `${from.slice(start.column).trim()} ...`;
      return {
        key: keyOf(m),
        file,
        line: start.line + 1,
        column: start.column + 1,
        kind: m.mutatorName,
        was: cut(was),
        now: cut(m.replacement.replace(/\s+/g, ' ')),
        lineText: from.trim(),
        before: (lines[start.line - 1] ?? '').trim(),
        after: (lines[start.line + 1] ?? '').trim(),
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** The test files that import each source file, directly or through others. */
export async function reach(vitest: Vitest, sources: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const file of sources) {
    vitest.config.related = [path.resolve(file)];
    out.set(file, (await vitest.getRelevantTestSpecifications()).map((s) => path.relative('.', s.moduleId)));
  }
  return out;
}

export interface Outcome {
  status: string;
  statusReason?: string;
  /** Reached outside a single test, so every test ran whose file imports the source; otherwise those of `coveredBy`. */
  static?: boolean;
  testsCompleted?: number;
  killedBy?: string[];
  coveredBy?: string[];
}
export interface Report {
  files: Record<string, { mutants: (Omit<Place, 'fileName'> & Outcome)[] }>;
  testFiles?: Record<string, { tests: { id: string; name: string }[] }>;
}

export const RANK: Status[] = ['noticed', 'timeout', 'error', 'notNoticed', 'notReached'];
export const STATUS: Record<string, Status> = { Killed: 'noticed', Timeout: 'timeout', RuntimeError: 'error', Survived: 'notNoticed', NoCoverage: 'notReached' };

/**
 * The tests of a part that may have noticed a mistake without being named. Stryker names none after a timeout, and none
 * of a file whose setup broke; when a test of another file failed as well, only the number of tests that ran tells.
 */
function unnamedOf(m: Outcome, offered: number[], killers: Set<number>, tests: Result['tests']): number[] {
  if (m.status === 'RuntimeError') {
    const broken = offered.filter((t) => m.statusReason?.includes(`/${tests[t]!.file}: `));
    return broken.length ? broken : offered;
  }
  if (m.status === 'Timeout') return offered;
  if (m.testsCompleted! >= offered.reduce((n, t) => n + tests[t]!.count!, 0)) return [];
  const named = new Set([...killers].map((t) => tests[t]!.file));
  return offered.filter((t) => !named.has(tests[t]!.file));
}

/**
 * The picked places as Stryker's `mutate`. It puts a counter on every mistake inside what it instruments, picked or not:
 * with whole files the loops of a source ran several times slower, and tests ran into their limit.
 */
export const placesOf = (picks: Planned[]) =>
  picks.map((m) => {
    const [, line, column, endLine, endColumn] = m.key.split('|');
    return `${m.file}:${Number(line) + 1}:${column}-${Number(endLine) + 1}:${endColumn}`;
  });

/** `tempDirName` takes Stryker's copy of the repo. Kinds that are not in `kinds` get no counter either. */
export function strykerSettings(picks: Planned[], kinds: string[], report: string, tempDirName: string, concurrency: number) {
  return {
    testRunner: 'vitest',
    vitest: { configFile: 'scripts/mistakes/vitest.config.ts', related: true, pool: 'forks' },
    plugins: ['@stryker-mutator/vitest-runner', './scripts/mistakes/pickPlugin.ts'],
    checkers: ['pick'],
    mutate: placesOf(picks),
    mutator: { excludedMutations: [...ORDER, ...OTHERS].filter((k) => !kinds.includes(k)) },
    coverageAnalysis: 'perTest',
    disableBail: true,
    timeoutMS: 60_000,
    // For the whole first run, in which each test may take 5 minutes (`vitest.config.ts`). Stryker's own limit is 5 for all.
    dryRunTimeoutMinutes: 30,
    concurrency,
    reporters: ['json', 'progress-append-only'],
    jsonReporter: { fileName: report },
    tempDirName,
    ignorePatterns: ['dist', 'data', '.claude', '.stryker-tmp'],
  };
}

/** Ends a process that was started `detached`, and every process it started: they are one group. */
export function end(child: ChildProcess | undefined) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // All of them are gone.
  }
}

export const testKey = (file: string, name: string) => `${file}\n${name}`;

/** What a report says of each mistake, and which of `tests` each of its test numbers stands for. */
export function readReport(report: Report, tests: Result['tests']) {
  const testIds = new Map(tests.map((t, i) => [testKey(t.file, t.name), i]));
  // Stryker numbers the tests anew in each run.
  const own = new Map<string, number>();
  for (const [testFile, { tests: list }] of Object.entries(report.testFiles ?? {})) {
    for (const { id, name } of list) {
      const test = testIds.get(testKey(path.relative('.', path.resolve(testFile)), name));
      if (test !== undefined) own.set(id, test);
    }
  }
  const outcomes = new Map<string, Outcome>();
  for (const [source, { mutants }] of Object.entries(report.files)) {
    for (const m of mutants) {
      const { start, end } = m.location;
      outcomes.set(keyOf({ ...m, fileName: source, location: { start: { line: start.line - 1, column: start.column - 1 }, end: { line: end.line - 1, column: end.column - 1 } } }), m);
    }
  }
  return { own, outcomes };
}

/** Who was asked about one mistake, who noticed it and who may have without being named. `reaching`: the test files that import its source. */
export function testsOf(m: Outcome, own: Map<string, number>, reaching: string[], tests: Result['tests']) {
  const known = (ids: string[] = []) => new Set(ids.flatMap((id) => own.get(id) ?? []));
  const offered = m.static ? [...new Set(own.values())].filter((t) => reaching.includes(tests[t]!.file)) : [...known(m.coveredBy)];
  const killers = known(m.killedBy);
  return { offered, killers, unnamed: unnamedOf(m, offered, killers, tests) };
}
