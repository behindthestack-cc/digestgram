/**
 * `npm run mistakes -- new-tests <commit>` (#251, for the reviewer of a ticket): which of the ticket's new tests notice
 * nothing that another test doesn't. Puts one mistake into each changed line of `src` and runs the ticket's test files
 * against it, here and not on GitHub. It only reads the working tree; what it needs of its own goes into the temporary
 * folder and `.stryker-tmp/`, and is removed again.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVitest, type Vitest } from 'vitest/node';
import { FOLDER, PROCESSES, takePlaces } from '../../tests/helpers/places.js';
import { mistakesIn, ORDER, reach, STATUS, strykerSettings, testKey, testsOf, type Outcome, type Planned } from './stryker.js';
import { place, type Result } from './result.js';

/** A ticket with this many new tests or fewer is read by hand (#239, D18). */
const MOST_BY_HAND = 30;
/** How many of the tests that notice the same are named beside a suspect. */
const MOST_BESIDE = 4;
/** A mistake is taken to hang after three times the normal time of its tests, and this long at least. */
const SLOW = { timeoutFactor: 3, timeoutMS: 5000 };

type Test = Result['tests'][number] & { count: number; line: number };

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const list = (command: string, ...args: string[]) => git(command, '-z', ...args).split('\0').filter(Boolean);
const isTestFile = (file: string) => /^tests\/.*\.test\.tsx?$/.test(file);
const isSource = (file: string) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts');

/** The tests of these files under `root`, without running any. Tests that are skipped are left out. */
async function testsIn(vitest: Vitest, files: string[]): Promise<Test[]> {
  if (files.length === 0) return [];
  const { testModules, unhandledErrors } = await vitest.collect(files);
  const tests = new Map<string, Test>();
  const broken = unhandledErrors.map((e) => (e as Error).message);
  for (const module of testModules) {
    const file = path.relative(vitest.config.root, module.moduleId);
    // A filter is a part of a name, so `a.test.ts` brings `a.test.tsx` with it.
    if (!files.includes(file)) continue;
    broken.push(...module.errors().map((e) => `${file}: ${e.message}`));
    for (const test of module.children.allTests()) {
      if (test.options.mode === 'skip' || test.options.mode === 'todo') continue;
      // As Stryker names it, the suites and the title with blanks between. `fullName` has ` > `, which a title may hold.
      const names = [test.name];
      for (let suite = test.parent; suite.type === 'suite'; suite = suite.parent) names.unshift(suite.name);
      const name = names.join(' ').trim();
      const held = tests.get(testKey(file, name));
      if (held) held.count++;
      else tests.set(testKey(file, name), { file, name, count: 1, line: test.location?.line ?? 1 });
    }
  }
  if (broken.length) throw new Error(`The test files can't be read:\n${broken.join('\n')}`);
  return [...tests.values()];
}

const vitestOf = (root: string) =>
  createVitest('test', { root, watch: false, includeTaskLocation: true, poolOptions: { forks: { maxForks: PROCESSES, minForks: 1 } } });

/** The tests of the test files as they were at `commit`, read from a copy of that commit in the temporary folder. */
async function testsBefore(commit: string, files: string[], folder: string): Promise<Test[]> {
  if (files.length === 0) return [];
  const archive = path.join(folder, 'before.tar');
  git('archive', '-o', archive, commit);
  const root = path.join(folder, 'before');
  fs.mkdirSync(root);
  execFileSync('tar', ['-xf', archive, '-C', root]);
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'));
  const vitest = await vitestOf(fs.realpathSync(root));
  try {
    return await testsIn(vitest, files);
  } finally {
    await vitest.close();
  }
}

/**
 * The tests that are new: more of a file and name than there were. One that only changed its file is not new, so those
 * that are gone from a file make up for as many of the same name elsewhere. A renamed test counts as new.
 */
function newOnes(now: Test[], before: Test[]): Map<Test, number> {
  const held = new Map(before.map((t) => [testKey(t.file, t.name), t.count]));
  const still = new Map(now.map((t) => [testKey(t.file, t.name), t.count]));
  const gone = new Map<string, number>();
  for (const t of before) gone.set(t.name, (gone.get(t.name) ?? 0) + Math.max(0, t.count - (still.get(testKey(t.file, t.name)) ?? 0)));
  const out = new Map<Test, number>();
  for (const t of now) {
    let more = t.count - (held.get(testKey(t.file, t.name)) ?? 0);
    const moved = Math.max(0, Math.min(more, gone.get(t.name) ?? 0));
    gone.set(t.name, (gone.get(t.name) ?? 0) - moved);
    more -= moved;
    if (more > 0) out.set(t, more);
  }
  return out;
}

interface Changed {
  /** Lines of code that are new or differ, per source file. Blank lines and comments aside. */
  lines: Map<string, number[]>;
  /** Places where lines only went away: nothing to make a mistake in. */
  removals: string[];
}

function changedLines(commit: string): Changed {
  const lines = new Map<string, number[]>();
  const removals: string[] = [];
  const add = (file: string, from: number, count: number) => {
    const text = fs.readFileSync(file, 'utf8').split('\n');
    for (let line = from; line < from + count; line++) {
      if (/^\s*($|\/\/|\/\*|\*)/.test(text[line - 1] ?? '')) continue;
      lines.set(file, [...(lines.get(file) ?? []), line]);
    }
  };
  let file = '';
  for (const row of git('-c', 'core.quotePath=false', 'diff', '-U0', '-M', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', commit, '--', 'src').split('\n')) {
    if (row.startsWith('+++ ')) file = row.startsWith('+++ b/') && isSource(row) ? row.slice(6) : '';
    const hunk = file && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (!hunk) continue;
    const from = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count === 0) removals.push(`${file}:${from}`);
    else add(file, from, count);
  }
  for (const f of list('ls-files', '--others', '--exclude-standard', '--', 'src').filter(isSource)) add(f, 1, fs.readFileSync(f, 'utf8').split('\n').length);
  return { lines, removals };
}

/** 3, 4, 5, 9 as `3-5, 9`. */
function ranges(numbers: number[]): string {
  const out: [number, number][] = [];
  for (const n of numbers) {
    const last = out.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
}

/** Ends Stryker and every process it started: they are one group. */
function end(child: ChildProcess | undefined) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // All of them are gone.
  }
}

/** What Stryker said until it ended or was stopped. */
interface Said {
  tests: string[];
  /** Who covers each mistake, known before any is tried. `outside`: reached outside a single test. */
  covering: Map<string, { coveredBy?: string[]; outside?: boolean }>;
  /** The mistakes that have a result, by their key. */
  results: Map<string, Outcome>;
  /** Stryker stopped before it had tried them all. */
  cut: boolean;
}

/**
 * Runs Stryker over the picked mistakes in a process group of its own, so that all of it can be ended at once, and
 * stops it when the time is up.
 */
async function runStryker(picks: Planned[], newIds: string[], testFiles: string[], folder: string, own: string, placeName: string, minutes: number, seconds: number, started: (child: ChildProcess) => void): Promise<Said> {
  const tried = path.join(folder, 'tried.jsonl');
  const write = (name: string, value: unknown) => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, JSON.stringify(value));
    return file;
  };
  // Only the picked places are instrumented: the counting in every expression of whole files makes the tests so much
  // slower that they run into their time limits.
  const ranges = picks.map((m) => {
    const [, line, column, endLine, endColumn] = m.key.split('|');
    return `${m.file}:${Number(line) + 1}:${column}-${Number(endLine) + 1}:${endColumn}`;
  });
  const settings = write('stryker.json', {
    ...strykerSettings(ranges, path.join(folder, 'report.json'), `${own}/sandbox`, PROCESSES),
    ...SLOW,
    reporters: ['tried', 'progress-append-only'],
  });
  const log = path.join(folder, 'stryker.log');
  const out = fs.openSync(log, 'w');
  const child = spawn(process.execPath, [path.resolve('node_modules/@stryker-mutator/core/bin/stryker.js'), 'run', settings], {
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      MISTAKES_TESTS: write('tests.json', testFiles),
      MISTAKES_PICKS: write('picks.json', picks.map((m) => m.key)),
      MISTAKES_NEW: write('new.json', newIds),
      MISTAKES_TRIED: tried,
      DIGESTGRAM_TEST_PLACE: placeName,
    },
  });
  started(child);
  let cut = false;
  // A timer for longer than 2 ** 31 - 1 ms (24 days) would go off at once.
  const timer = setTimeout(() => {
    cut = true;
    end(child);
  }, Math.min(seconds * 1000, 2 ** 31 - 1));
  const [code] = await once(child, 'exit');
  clearTimeout(timer);
  fs.closeSync(out);

  const said: { tests?: string[]; plan?: { id: string; key: string; static?: boolean; coveredBy?: string[] }[]; result?: Outcome & { id: string } }[] = [];
  // The last line may be half written.
  if (fs.existsSync(tried)) for (const line of fs.readFileSync(tried, 'utf8').split('\n').slice(0, -1)) said.push(JSON.parse(line));
  const plan = said.find((l) => l.plan)?.plan;
  if (cut && !plan) throw new Error(`NOTHING WAS JUDGED: the first run of the test files, without any mistake, took longer than the ${minutes} minutes. This says nothing about the new tests. Either give it longer (--minutes ${minutes * 4}) or read the new tests by hand.`);
  if ((!cut && code !== 0) || !plan) throw new Error(`Stryker broke off (${code}). Its last lines:\n${fs.readFileSync(log, 'utf8').split('\n').slice(-40).join('\n')}`);
  const keys = new Map(plan.map((m) => [m.id, m.key]));
  const results = new Map(said.flatMap((l) => (l.result ? [[keys.get(l.result.id)!, l.result] as const] : [])));
  const covering = new Map(plan.map((m) => [m.key, { coveredBy: m.coveredBy, outside: m.static }]));
  return { tests: said.find((l) => l.tests)!.tests!, covering, results, cut };
}

/** What one test noticed, and where the run can't say whether it was the only one. */
interface Seen {
  reached: boolean;
  noticed: Set<number>;
  /** Mistakes it may have noticed, without the run naming it, that no other test is named for. */
  hidden: Set<number>;
  /** Mistakes it covers that the time didn't allow to try. */
  untried: number;
}

/** Reads what Stryker said against the tests. Of the mistakes it got (`given`), those that a new test may reach are meant to be tried. */
function judge(mistakes: Planned[], given: Planned[], tests: Test[], reached: Map<string, string[]>, said: Said, added: Map<Test, number>) {
  const own = new Map(said.tests.flatMap((id) => {
    const [file, ...name] = id.split('#');
    const test = tests.findIndex((t) => testKey(t.file, t.name) === testKey(file!, name.join('#')));
    return test < 0 ? [] : [[id, test] as const];
  }));
  const found = new Set(own.values());
  // It runs only the test files that import a source it got.
  const ran = new Set(given.flatMap((m) => reached.get(m.file)!));
  const absent = tests.filter((test, t) => ran.has(test.file) && !found.has(t));
  if (absent.length) throw new Error(`Stryker left out ${absent.length} tests, such as ${absent[0]!.file} > ${absent[0]!.name}`);
  const seen: Seen[] = tests.map(() => ({ reached: false, noticed: new Set(), hidden: new Set(), untried: 0 }));
  const noticers: Set<number>[] = [];
  /** Changed places that say nothing about a new test: none reaches them, or there was no time. */
  const unreached: number[] = [];
  const untried: number[] = [];
  mistakes.forEach((mistake, i) => {
    noticers[i] = new Set();
    if (!given.includes(mistake)) return void unreached.push(i);
    const m = said.results.get(mistake.key);
    const status = m && STATUS[m.status];
    // Stryker also reports those the pick left out, as errors of compiling.
    if (!m || !status) {
      const covering = said.covering.get(mistake.key);
      if (!covering) throw new Error(`Stryker does not know ${mistake.key}.`);
      const by = covering.outside ? tests.flatMap((t, at) => (reached.get(mistake.file)!.includes(t.file) ? [at] : [])) : (covering.coveredBy ?? []).flatMap((id) => own.get(id) ?? []);
      if (!by.some((t) => added.has(tests[t]!))) return void unreached.push(i);
      if (!said.cut) throw new Error(`Stryker did not try ${mistake.key} (${m ? m.status : 'not in its report'}).`);
      for (const t of by) {
        seen[t]!.reached = true;
        seen[t]!.untried++;
      }
      return void untried.push(i);
    }
    const { offered, killers, unnamed } = status === 'notReached' ? { offered: [], killers: new Set<number>(), unnamed: [] } : testsOf(m, own, reached.get(mistake.file)!, tests);
    if (!offered.some((t) => added.has(tests[t]!)) && ![...killers].some((t) => added.has(tests[t]!))) unreached.push(i);
    noticers[i] = killers;
    for (const t of [...offered, ...killers]) seen[t]!.reached = true;
    for (const t of killers) seen[t]!.noticed.add(i);
    // A silence: whoever may have noticed it may be the only one, unless another is named for it.
    for (const t of unnamed) if (![...killers].some((other) => other !== t)) seen[t]!.hidden.add(i);
  });
  const timeouts = [...said.results.values()].filter((m) => m.status === 'Timeout').length;
  const tried = mistakes.length - unreached.length - untried.length;
  return { seen, noticers, unreached, untried, timeouts, tried };
}

/** `minutes`: the reviewer waits for this list, so after that long it says what it has (waiting for a place aside). */
export async function newTests(since: string, all: boolean, minutes: number): Promise<number> {
  const began = Date.now();
  process.chdir(git('rev-parse', '--show-toplevel').trim());
  let commit: string;
  try {
    commit = git('rev-parse', '--verify', '--quiet', `${since}^{commit}`).trim();
  } catch {
    throw new Error(`There is no commit ${since}.`);
  }

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-new-tests-'));
  const own = `.stryker-tmp/new-tests-${process.pid}`;
  let child: ChildProcess | undefined;
  const cleanUp = () => {
    end(child);
    // Again if need be: a process that is just ending may still write.
    for (const left of [folder, own]) fs.rmSync(left, { recursive: true, force: true, maxRetries: 5 });
    try {
      fs.rmdirSync('.stryker-tmp');
    } catch {
      // Another run's files are in it, or there is none.
    }
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const stop = () => {
    cleanUp();
    process.exit(130);
  };
  for (const signal of signals) process.on(signal, stop);

  try {
    const changedTests = [...list('diff', '--name-only', '--no-renames', commit, '--', 'tests'), ...list('ls-files', '--others', '--exclude-standard', '--', 'tests')].filter(isTestFile);
    const testFiles = [...new Set(changedTests.filter((f) => fs.existsSync(f)))].sort();
    const oldFiles = changedTests.filter((f) => list('ls-tree', '--name-only', commit, '--', f).length > 0);
    const vitest = await vitestOf(process.cwd());
    let tests: Test[];
    let reached: Map<string, string[]>;
    const changed = changedLines(commit);
    const sources = [...changed.lines.keys()].sort();
    let added: Map<Test, number>;
    let count: number;
    try {
      tests = await testsIn(vitest, testFiles);
      added = newOnes(tests, await testsBefore(commit, oldFiles, folder));
      count = [...added.values()].reduce((a, b) => a + b, 0);
      console.log(`${count} new tests since ${commit.slice(0, 8)}, in ${testFiles.length} changed test files.`);
      if (count === 0) return 0;
      if (count <= MOST_BY_HAND && !all) {
        console.log(`That is ${MOST_BY_HAND} or fewer: read them. To run the mistakes all the same, add --all.`);
        return 0;
      }
      reached = await reach(vitest, sources);
    } finally {
      await vitest.close();
    }

    // Stryker puts a counter on every mistake inside an instrumented place, not only on the picked one. A mistake that
    // spans lines, such as an emptied body, brings hundreds along and made tests several times slower.
    const inSources = sources.length ? await mistakesIn(sources, ORDER, (m) => m.location.start.line === m.location.end.line) : [];
    const mistakes = inSources.filter((m) => changed.lines.get(m.file)!.includes(m.line));
    const newIds = tests.filter((t) => added.has(t)).map((t) => `${t.file}#${t.name}`);
    const newFiles = new Set([...added.keys()].map((t) => t.file));
    const given = mistakes.filter((m) => reached.get(m.file)!.some((f) => newFiles.has(f)));
    let said: Said = { tests: [], covering: new Map(), results: new Map(), cut: false };
    let waited = 0;
    if (given.length) {
      console.log(`${given.length} mistakes in changed lines of ${new Set(given.map((m) => m.file)).size} files that new tests import. The list comes after ${minutes} minutes at most.`);
      const asked = Date.now();
      const held = await takePlaces(1, FOLDER, () => console.error(`Waiting for one of the places for test runs on this machine. Who holds them: lsof ${FOLDER}/*`));
      waited = Date.now() - asked;
      try {
        const left = Math.max(1, minutes * 60 - (Date.now() - began - waited) / 1000);
        said = await runStryker(given, newIds, testFiles, folder, own, held.names[0]!, minutes, left, (c) => (child = c));
      } finally {
        held();
      }
    }
    const judged = judge(mistakes, given, tests, reached, said, added);
    print(tests, added, judged, mistakes, changed, testFiles);
    console.log(`\n${judged.tried} mistakes tried, ${judged.timeouts} of them ended by time; ${judged.unreached.length} that no new test reaches, ${judged.untried.length} left out by the time limit.`);
    console.log(`\nTook ${Math.round((Date.now() - began) / 1000)} s. Load of this machine: ${os.loadavg().map((n) => n.toFixed(1)).join(' ')} on ${os.cpus().length} processors.`);
    return 0;
  } finally {
    cleanUp();
    for (const signal of signals) process.off(signal, stop);
  }
}

function print(tests: Test[], added: Map<Test, number>, { seen, noticers, unreached, untried }: ReturnType<typeof judge>, mistakes: Planned[], changed: Changed, testFiles: string[]) {
  const isNew = (t: number) => added.has(tests[t]!);
  const name = (t: number) => {
    const { file, line, name, count } = tests[t]!;
    return `${file}:${line}  ${name}${count > 1 ? `  (${count} tests of this name, not told apart)` : ''}`;
  };
  const ours = tests.flatMap((_, t) => (isNew(t) ? [t] : []));
  const where = (ids: Iterable<number>) => {
    const all = [...ids];
    return `${all.slice(0, 2).map((i) => place(mistakes[i]!)).join('; ')}${all.length > 2 ? `; and ${all.length - 2} more` : ''}`;
  };

  const shares = ours.filter((t) => {
    const { noticed, hidden } = seen[t]!;
    return noticed.size > 0 && hidden.size === 0 && [...noticed].every((m) => [...noticers[m]!].some((other) => other !== t));
  });
  const beside = (t: number) => {
    const { noticed } = seen[t]!;
    console.log(`      ${where(noticed)}`);
    // The fewest tests that together notice all of its mistakes, those that share the most first.
    const open = new Set(noticed);
    const shared = (other: number, of: Set<number>) => [...of].filter((m) => seen[other]!.noticed.has(m)).length;
    const others: number[] = [];
    while (open.size && others.length < MOST_BESIDE) {
      let best = -1;
      for (let other = 0; other < tests.length; other++) {
        if (other !== t && (best < 0 || shared(other, open) > shared(best, open))) best = other;
      }
      others.push(best);
      for (const m of seen[best]!.noticed) open.delete(m);
    }
    for (const other of others) console.log(`    also: ${name(other)}  (${shared(other, noticed)} of ${noticed.size}${isNew(other) ? ', new' : ''})`);
    if (open.size) console.log(`    also: further tests, for ${open.size} more of them`);
  };
  const suspects = shares.filter((t) => seen[t]!.untried === 0);
  console.log(`\nSUSPECTS: new tests whose mistakes are all noticed by another test too (${suspects.length})`);
  console.log('In a trial about 3 of 34 could go: read each beside the tests named with it, and keep it unless they check the same.');
  console.log('Two that only have each other are both listed: after removing one, the other may be alone.');
  for (const t of suspects) {
    console.log(`  ${name(t)}  (notices ${seen[t]!.noticed.size})`);
    beside(t);
  }
  const soFar = shares.filter((t) => seen[t]!.untried > 0);
  console.log(`\nSO FAR NOTHING OF THEIR OWN, BUT NOT SUSPECTS: the time limit left mistakes they cover untried (${soFar.length})`);
  for (const t of soFar) {
    console.log(`  ${name(t)}  (notices ${seen[t]!.noticed.size}, ${seen[t]!.untried} untried)`);
    beside(t);
  }
  console.log("\nCOULD NOT JUDGE: that they aren't listed above says nothing about these");
  const unsure = ours.filter((t) => seen[t]!.hidden.size > 0);
  const silent = ours.filter((t) => seen[t]!.noticed.size === 0 && seen[t]!.hidden.size === 0);
  const noticedNone = silent.filter((t) => seen[t]!.untried === 0);
  const groups: [string, number[]][] = [
    ['new tests that no mistake reached', noticedNone.filter((t) => !seen[t]!.reached)],
    ['new tests that mistakes reached and that noticed none', noticedNone.filter((t) => seen[t]!.reached)],
    ['new tests that noticed none of those tried, with more left untried', silent.filter((t) => seen[t]!.untried > 0)],
  ];
  for (const [title, ids] of groups) {
    console.log(`  ${title} (${ids.length})`);
    for (const t of ids) console.log(`    ${name(t)}`);
  }
  console.log(`  new tests that may be the only one to notice a mistake: a timeout or a broken setup names no test (${unsure.length})`);
  for (const t of unsure) console.log(`    ${name(t)}\n      ${where(seen[t]!.hidden)}`);
  const namesakes = ours.filter((t) => tests[t]!.count > 1 && seen[t]!.noticed.size > 0 && !unsure.includes(t) && !shares.includes(t));
  console.log(`  new tests that share their name with another of their file, which may notice the same (${namesakes.length})`);
  for (const t of namesakes) console.log(`    ${name(t)}`);

  const covered = new Set(mistakes.map((m) => `${m.file}:${m.line}`));
  const bare = [...changed.lines].map(([file, lines]) => [file, lines.filter((l) => !covered.has(`${file}:${l}`))] as const).filter(([, lines]) => lines.length);
  console.log(`  changed lines without a mistake (${bare.reduce((n, [, l]) => n + l.length, 0)} of ${[...changed.lines.values()].reduce((n, l) => n + l.length, 0)}); none in texts and object literals, and none that spans lines`);
  for (const [file, lines] of bare) console.log(`    ${file}: ${ranges(lines)}`);
  const places = (title: string, ids: number[]) => {
    const byFile = new Map<string, number[]>();
    for (const { file, line } of ids.map((i) => mistakes[i]!)) byFile.set(file, [...(byFile.get(file) ?? []), line]);
    console.log(`  ${title} (${ids.length})`);
    for (const [file, lines] of byFile) console.log(`    ${file}: ${ranges(lines.sort((a, b) => a - b))}`);
  };
  places('changed places not judged: no new test reaches them', unreached);
  places('changed places not tried: the time limit', untried);
  if (changed.removals.length) console.log(`  places where lines were only removed (${changed.removals.length})\n    ${changed.removals.join(', ')}`);
  console.log(`  Only the ticket's own ${testFiles.length} test files were compared: a test of another file may do the same as a new one.`);
  console.log('  A test that only starts the app as a process of its own is not seen.');
}
