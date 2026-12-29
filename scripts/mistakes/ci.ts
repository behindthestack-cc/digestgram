/**
 * The steps of the workflow `mistakes.yml` (#242): `plan` picks the mistakes and cuts the test files into parts,
 * `part <n>` runs Stryker for one part, `merge` puts the parts into one result. Each ends red rather than hand on
 * something empty.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createVitest } from 'vitest/node';
import { kindsOf, mistakesIn, RANK, reach, readReport, STATUS, strykerSettings, testKey, testsOf, type Planned, type Report } from './stryker.js';
import { summary, testName, type Mistake, type Result, type Status } from './result.js';

/** All outputs of a run, and Stryker's copy of the repo. Gitignored and no test of `npm test`. */
const OUT = '.stryker-tmp';
/**
 * More parts than the 12 machines the workflow takes at once: a machine that is done takes the next, so nobody has to
 * foresee how long a part takes. That can't be read from the test files: a mistake reached outside a single test runs
 * every test of its part, any other only those that cover it. Small parts keep the first kind cheap, too.
 */
const MOST_PARTS = 48;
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
  const vitest = await createVitest('test', { watch: false });
  const reached = await reach(vitest, sources);
  await vitest.close();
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
  write(`${OUT}/stryker-${n}.json`, strykerSettings(planned.sources, report, `${OUT}/sandbox-${n}`, Number(process.env.MISTAKES_CONCURRENCY ?? 4)));
  const run = spawnSync('npx', ['stryker', 'run', `${OUT}/stryker-${n}.json`], {
    stdio: 'inherit',
    env: { ...process.env, MISTAKES_TESTS: tests, MISTAKES_PICKS: picks },
  });
  if (run.status !== 0 || !fs.existsSync(report)) throw new Error(`Stryker broke off in part ${n}.`);
  write(`${OUT}/part-${n}.json`, { part: n, seconds: (Date.now() - started) / 1000, report: json(report) });
}

function merge() {
  const planned: Plan = json(`${OUT}/plan.json`);
  const found = planned.mistakes.map(() => ({ status: 'notReached' as Status, tests: new Set<number>(), unnamed: new Set<number>(), testFiles: new Set<string>() }));
  const tests: Result['tests'] = planned.tests;
  const parts: Result['parts'] = [];
  for (const [i, { testFiles, only }] of planned.parts.entries()) {
    const file = `${OUT}/part-${i + 1}.json`;
    if (!fs.existsSync(file)) throw new Error(`Part ${i + 1} of ${planned.parts.length} has no result: the run broke off.`);
    const { seconds, report }: { seconds: number; report: Report } = json(file);
    parts.push({ part: i + 1, seconds, testFiles });
    const { own, outcomes } = readReport(report, tests);
    const here = new Set(own.values());
    const absent = tests.filter((t, at) => testFiles.includes(t.file) && !here.has(at));
    if (absent.length) throw new Error(`Part ${i + 1} left out ${absent.length} tests, such as ${testName(absent[0]!)}`);
    for (const [at, { key, file: source }] of planned.mistakes.entries()) {
      if (only && !only.includes(at)) continue;
      const m = outcomes.get(key);
      const status = m && STATUS[m.status];
      if (!status) throw new Error(`Part ${i + 1} did not try ${key} (${m ? m.status : 'not in its report'}).`);
      if (status === 'notReached') continue;
      const held = found[at]!;
      if (RANK.indexOf(status) < RANK.indexOf(held.status)) held.status = status;
      const { killers, unnamed } = testsOf(m, own, planned.reached[source]!, tests);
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
