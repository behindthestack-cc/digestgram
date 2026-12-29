/**
 * The steps of the workflow `mistakes.yml` (#242): `plan` picks the mistakes and cuts the test files into parts,
 * `part <n>` runs Stryker for one part, `merge` puts the parts into one result. Each ends red rather than hand on
 * something empty.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Instrumenter } from '@stryker-mutator/instrumenter';
import { createVitest } from 'vitest/node';
import { keyOf, type Place } from './pickPlugin.js';
import { summary, testName, type Mistake, type Result, type Status } from './result.js';

/** All outputs of a run, and Stryker's copy of the repo. Gitignored and no test of `npm test`. */
const OUT = '.stryker-tmp';
/**
 * More parts than the 12 machines the workflow takes at once: a machine that is done takes the next, so nobody has to
 * foresee how long a part takes. That can't be read from the test files: a mistake reached outside a single test runs
 * every test of its part, any other only those that cover it. Small parts keep the first kind cheap, too.
 */
const MOST_PARTS = 48;
/** A line gets the first of these kinds that it has. Mistakes in texts and object literals are in no run. */
const ORDER = [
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
/** `comments` is small enough for every kind; the others get comparisons and and/or (ticket #242). */
const kindsOf = (module: string) => (module === 'comments' ? ORDER : ORDER.slice(0, 2));

type Planned = Omit<Mistake, 'status' | 'tests' | 'testFiles'> & { key: string };
interface Plan {
  module: string;
  commit: string;
  startedAt: string;
  sources: string[];
  partial: boolean;
  kinds: string[];
  mistakes: Planned[];
  /** The test files that import each source file, directly or through others. */
  reached: Record<string, string[]>;
  /** The tests that ran on the unchanged code. Stryker takes those with the same file and full name for one. */
  tests: { file: string; name: string; count: number }[];
  parts: Part[];
}

interface Part {
  testFiles: string[];
  /** Indexes of the mistakes this part makes, where a heavy test file is spread over parts; all of them otherwise. */
  only?: number[];
}

const testKey = (file: string, name: string) => `${file}\n${name}`;
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};

/** `mistakes/<module>/<name>[,file,file]`; `=` stands for `/` in a file, which lies under the module's folder. */
function fromRef(ref: string) {
  const [prefix, module, ...rest] = ref.split('/');
  if (prefix !== 'mistakes' || !module || !/^\w+$/.test(module) || rest.length === 0) throw new Error(`Not a tag of a mistake run: ${ref}`);
  const [, ...files] = rest.join('/').split(',');
  return { module, files: files.map((f) => `src/server/${module}/${f.replaceAll('=', '/')}`) };
}

async function mistakesIn(sources: string[], kinds: string[]): Promise<Planned[]> {
  const quiet = () => {};
  const logger = { trace: quiet, debug: quiet, info: quiet, warn: quiet, error: quiet, fatal: quiet, isTraceEnabled: () => false, isDebugEnabled: () => false, isInfoEnabled: () => false, isWarnEnabled: () => false, isErrorEnabled: () => false, isFatalEnabled: () => false };
  const files = sources.map((name) => ({ name: path.resolve(name), mutate: true, content: fs.readFileSync(name, 'utf8') }));
  const { mutants } = await new Instrumenter(logger).instrument(files, { plugins: null, excludedMutations: [], ignorers: [], legacyDecorators: false });
  const best = new Map<string, Place>();
  const rank = (m: Place) => kinds.indexOf(m.mutatorName);
  for (const m of mutants as readonly Place[]) {
    if (rank(m) < 0) continue;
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
async function reach(sources: string[]): Promise<Map<string, string[]>> {
  const vitest = await createVitest('test', { watch: false });
  const out = new Map<string, string[]>();
  for (const file of sources) {
    vitest.config.related = [path.resolve(file)];
    out.set(file, (await vitest.getRelevantTestSpecifications()).map((s) => path.relative('.', s.moduleId)));
  }
  await vitest.close();
  return out;
}

/** One run of the test files on the unchanged code: the seconds of each and its tests. Skipped tests are left out. */
function runUnchanged(testFiles: string[]): { seconds: Map<string, number>; tests: Plan['tests'] } {
  const report = `${OUT}/times.json`;
  const run = spawnSync('npx', ['vitest', 'run', ...testFiles, '--reporter=json', `--outputFile=${report}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (run.status !== 0) {
    const failed = fs.existsSync(report) ? json(report).testResults.filter((f: { status: string }) => f.status !== 'passed') : [];
    throw new Error(`The tests are red without any mistake: ${failed.map((f: { name: string }) => path.relative('.', f.name)).join(', ') || 'see the log'}`);
  }
  const seconds = new Map<string, number>();
  const tests = new Map<string, Plan['tests'][number]>();
  const results: { name: string; startTime: number; endTime: number; assertionResults: { fullName: string; status: string }[] }[] = json(report).testResults;
  for (const f of results) {
    const file = path.relative('.', f.name);
    for (const { fullName, status } of f.assertionResults) {
      if (status !== 'passed') continue;
      seconds.set(file, (f.endTime - f.startTime) / 1000);
      const name = fullName.trim();
      const held = tests.get(testKey(file, name));
      if (held) held.count++;
      else tests.set(testKey(file, name), { file, name, count: 1 });
    }
  }
  return { seconds, tests: [...tests.values()] };
}

/**
 * A file weighs its time for each mistake it reaches. One that weighs more than a part gets parts of its own, each with
 * a slice of the mistakes; the others go, the heaviest first, onto the lightest part so far. The heaviest part is first.
 */
function cutIntoParts(reached: Map<string, string[]>, mistakes: Planned[], seconds: Map<string, number>): (Part & { weight: number })[] {
  // A run of few mistakes needs no more parts than machines.
  const most = Math.min(MOST_PARTS, Math.max(12, mistakes.length));
  const weight = new Map<string, number>();
  const reaches = new Map<string, number[]>();
  for (const [source, testFiles] of reached) {
    const here = mistakes.filter((m) => m.file === source).length;
    for (const t of testFiles) {
      weight.set(t, (weight.get(t) ?? 0) + here * ((seconds.get(t) ?? 1) + 0.5));
      reaches.set(t, [...(reaches.get(t) ?? []), ...mistakes.flatMap((m, i) => (m.file === source ? [i] : []))]);
    }
  }
  const files = [...weight].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]);
  const share = files.reduce((n, [, w]) => n + w, 0) / most;
  const slicesOf = (file: string, w: number) => Math.min(Math.ceil(w / share), MOST_PARTS / 4, reaches.get(file)!.length);
  const heavy = files.filter(([file, w]) => slicesOf(file, w) > 1);
  const sliced = heavy.flatMap(([file, w]) => {
    const n = slicesOf(file, w);
    return Array.from({ length: n }, (_, i) => ({ weight: w / n, testFiles: [file], only: reaches.get(file)!.filter((_, at) => at % n === i) }));
  });
  const rest = files.filter(([file, w]) => slicesOf(file, w) <= 1);
  const bins = Array.from({ length: Math.min(Math.max(most - sliced.length, 12), rest.length) }, () => ({ weight: 0, testFiles: [] as string[] }));
  for (const [file, w] of rest) {
    const lightest = bins.reduce((a, b) => (b.weight < a.weight ? b : a));
    lightest.weight += w;
    lightest.testFiles.push(file);
  }
  return [...sliced, ...bins].sort((a, b) => b.weight - a.weight);
}

async function plan() {
  const startedAt = new Date().toISOString();
  const { module, files } = fromRef(process.env.GITHUB_REF_NAME ?? '');
  const folder = `src/server/${module}`;
  if (!fs.existsSync(folder)) throw new Error(`There is no module ${module}.`);
  const sources = files.length
    ? files
    : fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts')).map((f) => `${folder}/${f}`).sort();
  for (const f of sources) if (!fs.existsSync(f)) throw new Error(`There is no file ${f}.`);
  const kinds = kindsOf(module);
  const mistakes = await mistakesIn(sources, kinds);
  if (mistakes.length === 0) throw new Error('No mistake to make in these files.');
  const reached = await reach(sources);
  const testFiles = [...new Set([...reached.values()].flat())].sort();
  if (testFiles.length === 0) throw new Error('No test reaches these files.');
  const { seconds, tests } = runUnchanged(testFiles);
  if (tests.length === 0) throw new Error('No test ran: all that reach these files are skipped.');
  // A file whose tests are all skipped has nothing to notice with.
  for (const [source, files] of reached) reached.set(source, files.filter((f) => seconds.has(f)));
  const parts = cutIntoParts(reached, mistakes, seconds);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const planned: Plan = { module, commit, startedAt, sources, partial: files.length > 0, kinds, mistakes, reached: Object.fromEntries(reached), tests, parts: parts.map(({ testFiles, only }) => ({ testFiles, only })) };
  write(`${OUT}/plan.json`, planned);
  console.log(`${mistakes.length} mistakes in ${sources.length} files, ${seconds.size} test files, ${parts.length} parts`);
  parts.forEach((p, i) => console.log(`part ${i + 1}: weight ${Math.round(p.weight)}, ${p.testFiles.length} files${p.only ? `, ${p.only.length} of the mistakes` : ''}`));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `parts=${JSON.stringify(parts.map((_, i) => i + 1))}\n`);
}

function part(n: number) {
  const started = Date.now();
  const planned: Plan = json(`${OUT}/plan.json`);
  const own = planned.parts[n - 1];
  if (!own) throw new Error(`The plan has no part ${n}.`);
  const { testFiles, only } = own;
  const tests = path.resolve(OUT, `tests-${n}.json`);
  const picks = path.resolve(OUT, `picks-${n}.json`);
  write(tests, testFiles);
  write(picks, planned.mistakes.filter((_, i) => !only || only.includes(i)).map((m) => m.key));
  const report = `${OUT}/report-${n}.json`;
  write(`${OUT}/stryker-${n}.json`, {
    testRunner: 'vitest',
    vitest: { configFile: 'scripts/mistakes/vitest.config.ts', related: true, pool: 'forks' },
    plugins: ['@stryker-mutator/vitest-runner', './scripts/mistakes/pickPlugin.ts'],
    checkers: ['pick'],
    mutate: planned.sources,
    coverageAnalysis: 'perTest',
    disableBail: true,
    timeoutMS: 60_000,
    concurrency: Number(process.env.MISTAKES_CONCURRENCY ?? 4),
    reporters: ['json', 'progress-append-only'],
    jsonReporter: { fileName: report },
    tempDirName: `${OUT}/sandbox-${n}`,
    ignorePatterns: ['dist', 'data', '.claude', OUT],
  });
  const run = spawnSync('npx', ['stryker', 'run', `${OUT}/stryker-${n}.json`], {
    stdio: 'inherit',
    env: { ...process.env, MISTAKES_TESTS: tests, MISTAKES_PICKS: picks },
  });
  if (run.status !== 0 || !fs.existsSync(report)) throw new Error(`Stryker broke off in part ${n}.`);
  write(`${OUT}/part-${n}.json`, { part: n, seconds: (Date.now() - started) / 1000, report: json(report) });
}

interface Outcome {
  status: string;
  statusReason?: string;
  /** Reached outside a single test, so every test ran whose file imports the source; otherwise those of `coveredBy`. */
  static?: boolean;
  testsCompleted?: number;
  killedBy?: string[];
  coveredBy?: string[];
}
interface Report {
  files: Record<string, { mutants: (Omit<Place, 'fileName'> & Outcome)[] }>;
  testFiles?: Record<string, { tests: { id: string; name: string }[] }>;
}

const RANK: Status[] = ['noticed', 'timeout', 'error', 'notNoticed', 'notReached'];
const STATUS: Record<string, Status> = { Killed: 'noticed', Timeout: 'timeout', RuntimeError: 'error', Survived: 'notNoticed', NoCoverage: 'notReached' };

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

function merge() {
  const planned: Plan = json(`${OUT}/plan.json`);
  const found = planned.mistakes.map(() => ({ status: 'notReached' as Status, tests: new Set<number>(), unnamed: new Set<number>(), testFiles: new Set<string>() }));
  const tests: Result['tests'] = planned.tests;
  const testIds = new Map(tests.map((t, i) => [testKey(t.file, t.name), i]));
  const parts: Result['parts'] = [];
  for (const [i, { testFiles, only }] of planned.parts.entries()) {
    const file = `${OUT}/part-${i + 1}.json`;
    if (!fs.existsSync(file)) throw new Error(`Part ${i + 1} of ${planned.parts.length} has no result: the run broke off.`);
    const { seconds, report }: { seconds: number; report: Report } = json(file);
    parts.push({ part: i + 1, seconds, testFiles });
    // Stryker numbers the tests anew in each part.
    const own = new Map<string, number>();
    for (const [testFile, { tests: list }] of Object.entries(report.testFiles ?? {})) {
      for (const { id, name } of list) {
        const test = testIds.get(testKey(path.relative('.', path.resolve(testFile)), name));
        if (test !== undefined) own.set(id, test);
      }
    }
    const here = new Set(own.values());
    const absent = tests.filter((t, at) => testFiles.includes(t.file) && !here.has(at));
    if (absent.length) throw new Error(`Part ${i + 1} left out ${absent.length} tests, such as ${testName(absent[0]!)}`);
    const outcomes = new Map<string, Outcome>();
    for (const [source, { mutants }] of Object.entries(report.files)) {
      for (const m of mutants) {
        const { start, end } = m.location;
        outcomes.set(keyOf({ ...m, fileName: source, location: { start: { line: start.line - 1, column: start.column - 1 }, end: { line: end.line - 1, column: end.column - 1 } } }), m);
      }
    }
    for (const [at, { key, file: source }] of planned.mistakes.entries()) {
      if (only && !only.includes(at)) continue;
      const m = outcomes.get(key);
      const status = m && STATUS[m.status];
      if (!status) throw new Error(`Part ${i + 1} did not try ${key} (${m ? m.status : 'not in its report'}).`);
      if (status === 'notReached') continue;
      const held = found[at]!;
      if (RANK.indexOf(status) < RANK.indexOf(held.status)) held.status = status;
      const known = (ids: string[] = []) => new Set(ids.flatMap((id) => own.get(id) ?? []));
      const offered = m.static ? [...here].filter((t) => planned.reached[source]!.includes(tests[t]!.file)) : [...known(m.coveredBy)];
      const killers = known(m.killedBy);
      const unnamed = unnamedOf(m, offered, killers, tests);
      for (const t of killers) held.tests.add(t);
      for (const t of unnamed) held.unnamed.add(t);
      // Without a name the file is known only where there is one.
      const files = new Set(unnamed.map((t) => tests[t]!.file));
      for (const t of killers) held.testFiles.add(tests[t]!.file);
      if (files.size === 1) held.testFiles.add([...files][0]!);
    }
  }
  const sorted = (ids: Set<number>) => [...ids].sort((a, b) => a - b);
  const mistakes = planned.mistakes.map(({ key: _, ...m }, at): Mistake => {
    const { status, tests: by, unnamed, testFiles } = found[at]!;
    return { ...m, status, tests: sorted(by), unnamed: sorted(unnamed), testFiles: [...testFiles].sort() };
  });
  const finished = new Date();
  const result: Result = {
    format: 1,
    module: planned.module,
    commit: planned.commit,
    startedAt: planned.startedAt,
    finishedAt: finished.toISOString(),
    seconds: (finished.getTime() - Date.parse(planned.startedAt)) / 1000,
    sources: planned.sources,
    partial: planned.partial,
    kinds: planned.kinds,
    parts,
    tests,
    mistakes,
  };
  write(`${OUT}/result.json`, result);
  console.log(summary(result));
}

const [step, arg] = process.argv.slice(2);
if (step === 'plan') await plan();
else if (step === 'part') part(Number(arg));
else if (step === 'merge') merge();
else throw new Error('Use: ci.ts plan | part <n> | merge');
