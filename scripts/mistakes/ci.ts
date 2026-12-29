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
import { summary, type Mistake, type Result, type Status } from './result.js';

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
  parts: Part[];
}

interface Part {
  testFiles: string[];
  /** Indexes of the mistakes this part makes, where a heavy test file is spread over parts; all of them otherwise. */
  only?: number[];
}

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

/** Seconds of each test file, from one run of them on the unchanged code. */
function secondsOf(testFiles: string[]): Map<string, number> {
  const report = `${OUT}/times.json`;
  const run = spawnSync('npx', ['vitest', 'run', ...testFiles, '--reporter=json', `--outputFile=${report}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (run.status !== 0) {
    const failed = fs.existsSync(report) ? json(report).testResults.filter((f: { status: string }) => f.status !== 'passed') : [];
    throw new Error(`The tests are red without any mistake: ${failed.map((f: { name: string }) => path.relative('.', f.name)).join(', ') || 'see the log'}`);
  }
  return new Map(json(report).testResults.map((f: { name: string; startTime: number; endTime: number }) => [path.relative('.', f.name), (f.endTime - f.startTime) / 1000]));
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
  const parts = cutIntoParts(reached, mistakes, secondsOf(testFiles));
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const planned: Plan = { module, commit, startedAt, sources, partial: files.length > 0, kinds, mistakes, parts: parts.map(({ testFiles, only }) => ({ testFiles, only })) };
  write(`${OUT}/plan.json`, planned);
  console.log(`${mistakes.length} mistakes in ${sources.length} files, ${testFiles.length} test files, ${parts.length} parts`);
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

interface Report {
  files: Record<string, { mutants: (Omit<Place, 'fileName'> & { status: string; killedBy?: string[]; coveredBy?: string[] })[] }>;
  testFiles?: Record<string, { tests: { id: string; name: string }[] }>;
}

const RANK: Status[] = ['noticed', 'timeout', 'error', 'notNoticed', 'notReached'];
const STATUS: Record<string, Status> = { Killed: 'noticed', Timeout: 'timeout', RuntimeError: 'error', Survived: 'notNoticed', NoCoverage: 'notReached' };

function merge() {
  const planned: Plan = json(`${OUT}/plan.json`);
  const found = new Map<string, { status: Status; tests: Set<number>; covering: Set<string> }>();
  const tests: Result['tests'] = [];
  const testIds = new Map<string, number>();
  const parts: Result['parts'] = [];
  for (const [i, { testFiles }] of planned.parts.entries()) {
    const file = `${OUT}/part-${i + 1}.json`;
    if (!fs.existsSync(file)) throw new Error(`Part ${i + 1} of ${planned.parts.length} has no result: the run broke off.`);
    const { seconds, report }: { seconds: number; report: Report } = json(file);
    parts.push({ part: i + 1, seconds, testFiles });
    // Stryker numbers the tests anew in each part.
    const own = new Map<string, number>();
    for (const [testFile, { tests: list }] of Object.entries(report.testFiles ?? {})) {
      const relative = path.relative('.', path.resolve(testFile));
      for (const t of list) {
        const name = `${relative}\n${t.name}`;
        if (!testIds.has(name)) testIds.set(name, tests.push({ file: relative, name: t.name }) - 1);
        own.set(t.id, testIds.get(name)!);
      }
    }
    for (const [source, { mutants }] of Object.entries(report.files)) {
      for (const m of mutants) {
        const status = STATUS[m.status];
        if (!status) continue;
        const { start, end } = m.location;
        const key = keyOf({ ...m, fileName: source, location: { start: { line: start.line - 1, column: start.column - 1 }, end: { line: end.line - 1, column: end.column - 1 } } });
        const held = found.get(key) ?? { status: 'notReached' as Status, tests: new Set<number>(), covering: new Set<string>() };
        if (RANK.indexOf(status) < RANK.indexOf(held.status)) held.status = status;
        for (const id of m.killedBy ?? []) if (own.has(id)) held.tests.add(own.get(id)!);
        for (const id of m.coveredBy ?? []) if (own.has(id)) held.covering.add(tests[own.get(id)!]!.file);
        found.set(key, held);
      }
    }
  }
  if (tests.length === 0) throw new Error('No test ran.');
  const lost = planned.mistakes.filter((m) => !found.has(m.key));
  if (lost.length) throw new Error(`${lost.length} picked mistakes are in no part's report, such as ${lost[0]!.key}`);
  const mistakes = planned.mistakes.map(({ key, ...m }): Mistake => {
    const { status, tests: by, covering } = found.get(key)!;
    const noticedIn = [...by].map((t) => tests[t]!.file);
    // A timeout or an error names no test; its file is known where only one file reaches the line.
    const where = noticedIn.length ? noticedIn : (status === 'timeout' || status === 'error') && covering.size === 1 ? [...covering] : [];
    return { ...m, status, tests: [...by].sort((a, b) => a - b), testFiles: [...new Set(where)].sort() };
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
