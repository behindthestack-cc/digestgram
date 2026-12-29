/**
 * The steps of the workflow `mistakes.yml` (#242): `plan` picks the mistakes and cuts the test files into parts,
 * `part <n>` runs Stryker for one part, `merge` puts the parts into one result. Each ends red rather than hand on
 * something empty.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { createVitest } from 'vitest/node';
import { dropChanceHits } from './alone.js';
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
  redOnce?: string[];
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

interface FileResult {
  name: string;
  status: string;
  message: string;
  startTime: number;
  endTime: number;
  assertionResults: { fullName: string; status: string; failureMessages: string[] }[];
}

/** Runs the test files once; what is red is named with its first error line. */
function vitestRun(testFiles: string[]): { green: boolean; results: FileResult[]; named: string[] } {
  const named: string[] = [];
  const report = `${OUT}/times.json`;
  fs.rmSync(report, { force: true });
  const run = spawnSync('npx', ['vitest', 'run', ...testFiles, '--reporter=json', `--outputFile=${report}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  const results: FileResult[] = fs.existsSync(report) ? json(report).testResults : [];
  for (const f of results.filter((f) => f.status !== 'passed')) {
    const red = f.assertionResults.filter((t) => t.status === 'failed').map((t) => [t.fullName.trim(), t.failureMessages[0] ?? '']);
    for (const [name, why] of red.length ? red : [['(the file)', f.message]]) {
      named.push(testName({ file: path.relative('.', f.name), name: name! }));
      console.log(`RED WITHOUT ANY MISTAKE: ${named.at(-1)}: ${why!.split('\n')[0]}`);
    }
  }
  return { green: run.status === 0, results, named };
}

/**
 * One run of the test files on the unchanged code: the seconds of each and its tests. Skipped tests are left out. A file
 * that is red runs once more, for a test that fails now and then (#224).
 */
function runUnchanged(testFiles: string[]): { seconds: Map<string, number>; tests: Plan['tests']; redOnce: string[] } {
  let { green, results, named: redOnce } = vitestRun(testFiles);
  if (!green) {
    const red = results.filter((f) => f.status !== 'passed').map((f) => path.relative('.', f.name));
    const again = red.length ? vitestRun(red) : undefined;
    if (!again?.green) throw new Error(`The tests are red without any mistake: ${red.join(', ') || 'see the log'}`);
    console.log(`Green in a second run, so the run goes on: ${red.join(', ')}`);
    // By name: vitest takes `a.test.ts` for `a.test.tsx` too, and a file must not count twice.
    const anew = new Set(again.results.map((f) => f.name));
    results = [...results.filter((f) => !anew.has(f.name)), ...again.results];
  }
  // A file that broke off is no red one in the report. Nothing would miss its tests later.
  const whole = new Set(results.filter((f) => f.assertionResults.length > 0 && f.assertionResults.every((t) => t.status !== 'pending')).map((f) => path.relative('.', f.name)));
  const brokenOff = testFiles.filter((f) => !whole.has(f));
  if (brokenOff.length) throw new Error(`These test files did not run to their end: ${brokenOff.join(', ')}`);
  const seconds = new Map<string, number>();
  const tests = new Map<string, Plan['tests'][number]>();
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
  return { seconds, tests: [...tests.values()], redOnce };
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
  const { seconds, tests, redOnce } = runUnchanged(testFiles);
  if (tests.length === 0) throw new Error('No test ran: all that reach these files are skipped.');
  // A file whose tests are all skipped has nothing to notice with.
  for (const [source, files] of reached) reached.set(source, files.filter((f) => seconds.has(f)));
  const parts = cutIntoParts(reached, mistakes, seconds);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const planned: Plan = { module, commit, startedAt, sources, partial: files.length > 0, kinds, mistakes, reached: Object.fromEntries(reached), tests, parts: parts.map(({ testFiles, only }) => ({ testFiles, only })), ...(redOnce.length && { redOnce }) };
  write(`${OUT}/plan.json`, planned);
  console.log(`${mistakes.length} mistakes in ${sources.length} files, ${seconds.size} test files, ${parts.length} parts`);
  parts.forEach((p, i) => console.log(`part ${i + 1}: weight ${Math.round(p.weight)}, ${p.testFiles.length} files${p.only ? `, ${p.only.length} of the mistakes` : ''}`));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `parts=${JSON.stringify(parts.map((_, i) => i + 1))}\n`);
}

async function part(n: number) {
  const started = Date.now();
  const planned: Plan = json(`${OUT}/plan.json`);
  const own = planned.parts[n - 1];
  if (!own) throw new Error(`The plan has no part ${n}.`);
  const { testFiles, only } = own;
  const tests = path.resolve(OUT, `tests-${n}.json`);
  const picks = path.resolve(OUT, `picks-${n}.json`);
  write(tests, testFiles);
  const picked = planned.mistakes.filter((_, i) => !only || only.includes(i));
  write(picks, picked.map((m) => m.key));
  const report = `${OUT}/report-${n}.json`;
  const atOnce = Number(process.env.MISTAKES_CONCURRENCY ?? 4);
  const settings = strykerSettings(picked, planned.kinds, report, `${OUT}/sandbox-${n}`, atOnce);
  write(`${OUT}/stryker-${n}.json`, { ...settings, reporters: [...settings.reporters, 'tried'] });
  const tried = path.resolve(OUT, `tried-${n}.jsonl`);
  const log = path.resolve(OUT, `stryker-${n}.log`);
  const stryker = () => {
    fs.rmSync(tried, { force: true });
    // Through `tee`: the log shows how far the part is while it runs, and the file names the red tests afterwards.
    return spawnSync('bash', ['-c', 'set -o pipefail; npx stryker run "$0" 2>&1 | tee "$1"', `${OUT}/stryker-${n}.json`, log], {
      stdio: 'inherit',
      env: { ...process.env, MISTAKES_TESTS: tests, MISTAKES_PICKS: picks, MISTAKES_TRIED: tried },
    });
  };
  let run = stryker();
  let redOnce: string[] = [];
  // Broken off in its first run, without any mistake: once more, for a test that fails now and then (#224). The plan of
  // the mistakes is written down only after that run.
  if (run.status !== 0 && !(fs.existsSync(tried) && fs.readFileSync(tried, 'utf8').includes('{"plan"'))) {
    const said = stripVTControlCharacters(fs.readFileSync(log, 'utf8')).split('tests failed in the initial test run:')[1];
    // A name has one tab before it, its error on the next line has two.
    const names = [...(said ?? '').matchAll(/^\t(?!\t)(.+)\n\t\t/gm)].map((m) => m[1]!.trim());
    redOnce = (names.length ? names : ['its first run broke off, no test named (see its log)']).map((name) => `part ${n}: ${name}`);
    console.log(`Stryker broke off before any mistake: part ${n} starts once more. Red: ${redOnce.join('; ')}`);
    run = stryker();
  }
  if (run.status !== 0 || !fs.existsSync(report)) throw new Error(`Stryker broke off in part ${n}.`);
  const checked: Report = json(report);
  const redAlone = await dropChanceHits(checked, OUT, atOnce);
  write(`${OUT}/part-${n}.json`, { part: n, seconds: (Date.now() - started) / 1000, redOnce, redAlone, report: checked });
}

function merge() {
  const planned: Plan = json(`${OUT}/plan.json`);
  const found = planned.mistakes.map(() => ({ status: 'notReached' as Status, tests: new Set<number>(), unnamed: new Set<number>(), testFiles: new Set<string>() }));
  const tests: Result['tests'] = planned.tests;
  const parts: Result['parts'] = [];
  const redOnce = [...(planned.redOnce ?? [])];
  const redAlone = new Set<string>();
  for (const [i, { testFiles, only }] of planned.parts.entries()) {
    const file = `${OUT}/part-${i + 1}.json`;
    if (!fs.existsSync(file)) throw new Error(`Part ${i + 1} of ${planned.parts.length} has no result: the run broke off.`);
    const { seconds, report, redOnce: red, redAlone: chance }: { seconds: number; report: Report; redOnce?: string[]; redAlone: string[] } = json(file);
    redOnce.push(...(red ?? []));
    for (const t of chance) redAlone.add(t);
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
    ...(redOnce.length && { redOnce }),
    ...(redAlone.size && { redAlone: [...redAlone].sort() }),
  };
  write(`${OUT}/result.json`, result);
  console.log(summary(result));
}

const [step, arg] = process.argv.slice(2);
if (step === 'plan') await plan();
else if (step === 'part') await part(Number(arg));
else if (step === 'merge') merge();
else throw new Error('Use: ci.ts plan | part <n> | merge');
