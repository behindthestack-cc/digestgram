/**
 * Deliberate mistakes (#242): `npm run mistakes -- run <module> [source files]` starts a run on GitHub and fetches
 * its result, `list <result>` says what no test notices, `compare <first> <second>` is red when a mistake noticed
 * before isn't noticed any more. `new-tests <commit>` runs here (`mistakes/newTests.ts`). Exit: 0 fine, 1 red, 2
 * broken or wrongly called.
 */
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { promisify, stripVTControlCharacters } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { counts, groups, isComplete, isNoticed, match, place, readResult, summary, testName, type Result } from './mistakes/result.js';

const USE = `Use:
  npm run mistakes -- run <module> [source files] [--out <folder>]
  npm run mistakes -- list <result>
  npm run mistakes -- compare <first result> <second result>
  npm run mistakes -- new-tests <commit> [--all] [--minutes <n>]   (5 minutes unless said)`;

const sh = (command: string, args: string[]) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/** As `sh`, but a signal is heard while it runs. `child` is the process. */
const shLater = (command: string, args: string[]) => promisify(execFile)(command, args, { encoding: 'utf8', maxBuffer: 1 << 26 });

/**
 * In a process group of its own, so that it goes on when this script is killed, which may be seconds after the signal
 * that stopped it. Its errors go to a file: a pipe would break with the script. Resolves to what it said when it failed.
 */
function goesOn(command: string, args: string[]): Promise<string | undefined> {
  const file = path.join(os.tmpdir(), `digestgram-mistakes-${randomBytes(6).toString('hex')}.log`);
  const errors = fs.openSync(file, 'w');
  const child = spawn(command, args, { detached: true, stdio: ['ignore', 'ignore', errors] });
  fs.closeSync(errors);
  return new Promise((resolve) => {
    const done = (failed?: string) => {
      const said = failed === undefined ? undefined : `${failed}\n${fs.readFileSync(file, 'utf8').trim()}`;
      fs.rmSync(file, { force: true });
      resolve(said);
    };
    child.on('error', (err) => done(err.message));
    child.on('exit', (code, signal) => done(code === 0 ? undefined : `${command} ended with ${signal ?? code}.`));
  });
}

/** GitHub may still carry out a push that was killed, after the first removal: hence a second one. */
const REMOVE_TWICE = 'git push origin "$0"; sleep 5; git push origin "$0"';
/** GitHub shows the run of a tag some seconds after the push. */
const FIND_AND_CANCEL = `for i in 1 2 3 4 5; do
  id=$(gh run list --workflow mistakes.yml --branch "$0" --json databaseId --jq '.[].databaseId')
  [ "$id" ] && exec gh run cancel "$id"
  sleep 5
done
exit 1`;

const OLD = 'It is from before runs recorded which tests a timeout or a broken file hid, and how many tests bear one name.';
type Test = Result['tests'][number];
const several = (t: Test) => (t.count && t.count > 1 ? `  (${t.count} tests of this name, not told apart)` : '');
const hidden = (n: number) => (n ? `, and ${n} more where a timeout or a broken setup names no test` : '');

const fewer = (before: Test, now: Test) => (now.count ?? Infinity) < (before.count ?? 0);

function list(r: Result) {
  console.log(summary(r));
  if (!isComplete(r)) console.log(`CAREFUL with the groups of this result. ${OLD}`);
  const open = r.mistakes.filter((m) => !isNoticed(m));
  console.log(`\nNOT NOTICED (${open.length})`);
  for (const m of open) console.log(`  ${place(m)}${m.status === 'notReached' ? '  (no test reaches it)' : ''}`);
  const { same, notJudged, rest } = groups(r);
  const line = (t: number) => {
    const name = testName(r.tests[t]!);
    return `${name}${several(r.tests[t]!)}${r.redAlone?.includes(name) ? '  (red alone, so it may notice more than is said here)' : ''}`;
  };
  console.log(`\nSAME SET: tests that notice exactly the same mistakes (${same.length} groups)`);
  same.forEach((g, i) => {
    console.log(`  group ${i + 1}, ${g.mistakes} ${g.mistakes === 1 ? 'mistake' : 'mistakes'}${hidden(g.unnamed)}`);
    for (const t of g.tests) console.log(`    ${line(t)}`);
  });
  console.log(`\nNOT JUDGED: tests that noticed no mistake by name (${notJudged.length})`);
  for (const { test, unnamed } of notJudged) console.log(`  ${line(test)}${unnamed ? `  (${unnamed} where a timeout or a broken setup names no test)` : ''}`);
  console.log(`\nREST: ${rest} tests`);
}

function compare(first: Result, second: Result): number {
  if (first.module !== second.module) throw new Error(`Not comparable: ${first.module} and ${second.module}.`);
  console.log(`first:  ${summary(first)}\nsecond: ${summary(second)}`);
  // A run of some files says nothing about the others.
  const asked = second.partial ? first.mistakes.filter((m) => second.sources.includes(m.file)) : first.mistakes;
  if (second.partial) console.log(`The second run covered only ${second.sources.join(', ')}: only those are compared.`);
  const { pairs, moved, unmatched, added } = match(asked, second.mistakes);
  if (pairs.size === 0) throw new Error('Broken comparison: no mistake of the first result is in the second.');
  const lost = asked.filter((m) => isNoticed(m) && pairs.has(m) && !isNoticed(pairs.get(m)!));
  const alone = unmatched.filter(isNoticed);
  const unseen = added.filter((m) => !isNoticed(m));
  console.log(`${pairs.size} of ${asked.length} mistakes of the first are in the second.`);
  const after = new Map(second.tests.map((t) => [testName(t), t]));
  const nowOf = (t: Test) => after.get(testName(t));
  console.log(`\nLOST: noticed in the first, not in the second (${lost.length})`);
  for (const m of lost) {
    const now = pairs.get(m)!;
    console.log(`  ${place(m)}${now.file === m.file && now.line === m.line ? '' : `  now ${now.file}:${now.line}`}`);
    for (const t of m.tests.map((i) => first.tests[i]!)) {
      const elsewhere = second.tests.find((s) => s.name === t.name && s.file !== t.file);
      const still = nowOf(t);
      const where = still ? (fewer(t, still) ? `${still.count} of ${t.count} still there` : 'still there') : elsewhere ? `now in ${elsewhere.file}` : 'gone';
      console.log(`    noticed before by ${testName(t)} (${where})`);
    }
    if (m.tests.length === 0) console.log(`    noticed before by ${m.status}${m.testFiles.length ? ` in ${m.testFiles.join(', ')}` : ''}`);
  }
  const byOthers = [...pairs].filter(([m, now]) => {
    const names = (of: Result, ids: number[]) => ids.map((t) => of.tests[t]!.name);
    const before = new Set(names(first, [...m.tests, ...(m.unnamed ?? [])]));
    const noticing = names(second, now.tests);
    return m.tests.length > 0 && noticing.length > 0 && noticing.every((name) => !before.has(name) && first.tests.some((t) => t.name === name));
  });
  console.log(`\nONLY BY OTHERS: noticed now only by tests that were there before and didn't notice it; they may fail now and then, check by hand (${byOthers.length})`);
  for (const [m, now] of byOthers) console.log(`  ${place(m)}\n${now.tests.map((t) => `    noticed now by ${testName(second.tests[t]!)}`).join('\n')}`);
  console.log(`\nNO COUNTERPART: noticed in the first, not found in the second; check by hand (${alone.length})`);
  for (const m of alone) console.log(`  ${place(m)}`);
  console.log(`\nNEW: only in the second, and not noticed there (${unseen.length})`);
  for (const m of unseen) console.log(`  ${place(m)}`);
  console.log(`\nMOVED: paired only because the same line is in another file; look whether it is the same code (${moved.length})`);
  for (const m of moved) console.log(`  ${place(m)}  moved to ${pairs.get(m)!.file}:${pairs.get(m)!.line}`);
  const less = first.tests.filter((t) => nowOf(t) && fewer(t, nowOf(t)!));
  console.log(`\nFEWER TESTS OF ONE NAME: which of them noticed what is not known (${less.length})`);
  for (const t of less) console.log(`  ${testName(t)}: ${t.count} before, ${nowOf(t)!.count} now`);
  const three = (r: Result) => {
    const { same, notJudged, rest } = groups(r);
    return `${same.reduce((n, g) => n + g.tests.length, 0)} same set in ${same.length} groups, ${notJudged.length} not judged, ${rest} rest`;
  };
  console.log(`\nTests, first: ${three(first)}. Second: ${three(second)}. \`list\` names them.`);
  for (const [name, r] of [['first', first], ['second', second]] as const) if (!isComplete(r)) console.log(`CAREFUL with the ${name} result's groups. ${OLD}`);
  console.log(`Not noticed: ${counts(first).all - counts(first).noticed} in the first, ${counts(second).all - counts(second).noticed} in the second.`);
  const byHand = [[alone.length, 'without a counterpart'], [byOthers.length, 'noticed only by others'], [moved.length, 'moved']].filter(([n]) => n).map(([n, why]) => `${n} ${why}`);
  const left = byHand.length ? ` Left to check by hand: ${byHand.join(', ')}.` : '';
  console.log(lost.length ? `\nRED: ${lost.length} mistakes are no longer noticed.${left}` : `\nGREEN: every matched mistake noticed before is still noticed.${left}`);
  return lost.length ? 1 : 0;
}

/** What a failed job of a run says went red, else the last lines of its log. */
async function whyFailed(job: number): Promise<string> {
  try {
    const { stdout: log } = await shLater('gh', ['api', `repos/{owner}/{repo}/actions/jobs/${job}/logs`]);
    const all = log.split('\n').map((l) => stripVTControlCharacters(l).replace(/^\S+Z /, ''));
    // What was red once and green when run again is not why it failed.
    const lines = all.slice(all.findLastIndex((l) => /^(Green in a second run|Stryker broke off before any mistake)/.test(l)) + 1);
    const red = lines.filter((l) => l.startsWith('RED WITHOUT ANY MISTAKE'));
    if (red.length) return red.join('\n');
    const first = lines.findLastIndex((l) => l.includes('ERROR DryRunExecutor'));
    if (first >= 0) {
      const said = lines.slice(first);
      return said.slice(0, said.findIndex((l) => l.includes('ERROR Stryker'))).slice(0, 20).join('\n');
    }
    const end = lines.findIndex((l) => l.startsWith('##[error]'));
    return lines.slice(0, end < 0 ? lines.length : end + 1).slice(-15).join('\n');
  } catch (err) {
    return `Its log can't be read: ${(err as Error).message}`;
  }
}

async function run(module: string, files: string[], out: string): Promise<number> {
  const folder = `src/server/${module}`;
  if (!fs.existsSync(folder)) throw new Error(`There is no module ${module} (no ${folder}).`);
  const inside = files.map((f) => {
    const relative = path.relative(folder, f);
    if (relative.startsWith('..') || !fs.existsSync(f)) throw new Error(`${f} is no file of ${folder}.`);
    return relative.split(path.sep).join('=');
  });
  if (sh('git', ['status', '--porcelain'])) throw new Error('The run takes the last commit: commit your changes first.');
  const commit = sh('git', ['rev-parse', 'HEAD']);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  // Two agents may start in the same second from the same commit.
  const runName = `${stamp}-${commit.slice(0, 8)}-${randomBytes(3).toString('hex')}`;
  const name = [runName, ...inside].join(',');
  if (Buffer.byteLength(name) > 240) throw new Error('Too many source files for one tag name: name fewer, or none for the whole module.');
  const tag = `mistakes/${module}/${name}`;

  const remove = async () => {
    const ref = `:refs/tags/${tag}`;
    const removing = pushing ? goesOn('sh', ['-c', REMOVE_TWICE, ref]) : goesOn('git', ['push', 'origin', ref]);
    try {
      sh('git', ['tag', '-d', tag]); // here only if a fetch of this repo took it while the run lasted
    } catch {
      // There is none.
    }
    const failed = await removing;
    if (failed === undefined) {
      console.log(`Removed the tag ${tag} on GitHub.`);
      return;
    }
    let there = true;
    try {
      there = sh('git', ['ls-remote', 'origin', `refs/tags/${tag}`]) !== '';
    } catch {
      // Not reachable: say so below.
    }
    if (there) console.error(`COULD NOT REMOVE the tag on GitHub. Remove it with: git push origin :refs/tags/${tag}\n${failed}`);
  };
  let removal: Promise<void> | undefined;
  const removeTag = () => (removal ??= remove());
  let id: number | undefined;
  let over = false;
  let stopping = false;
  let pushing: ChildProcess | undefined;
  const byHand = `Look with: gh run list --workflow mistakes.yml --branch ${tag}\nand cancel what is there with: gh run cancel <id>`;
  // A run that nobody waits for would hold up the next mistake run: only one goes at a time.
  const cancelRun = async () => {
    if (over) return;
    if (!id) {
      console.log("The number of the run isn't known yet. Looking for it for up to half a minute, to cancel it; that goes on without this command.");
      const failed = await goesOn('sh', ['-c', FIND_AND_CANCEL, tag]);
      if (failed === undefined) console.log('Asked GitHub to cancel the run.');
      else console.error(`No run was cancelled. ${byHand}\n${failed}`);
      return;
    }
    const failed = await goesOn('gh', ['run', 'cancel', String(id)]);
    if (failed === undefined) console.log(`Asked GitHub to cancel run ${id}.`);
    else console.error(`COULD NOT CANCEL run ${id} on GitHub. Cancel it with: gh run cancel ${id}\n${failed}`);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      pushing?.kill(); // what isn't public yet stays so
      // Both at once: whoever stops this script may kill it a moment later.
      await Promise.all([cancelRun(), removeTag()]);
      process.exit(130);
    });
  }

  try {
    console.log(`Pushing ${commit.slice(0, 8)} as tag ${tag}. It and the commits below it become public.`);
    const push = shLater('git', ['push', 'origin', `${commit}:refs/tags/${tag}`]);
    pushing = push.child;
    await push;
    pushing = undefined;
    for (let i = 0; i < 36 && !id; i++) {
      await sleep(5000);
      const runs: { databaseId: number; headBranch: string }[] = JSON.parse((await shLater('gh', ['run', 'list', '--commit', commit, '--json', 'databaseId,headBranch'])).stdout);
      id = runs.find((r) => r.headBranch === tag)?.databaseId;
    }
    if (!id) throw new Error('GitHub started no run for the tag within three minutes.');
    console.log(`Run ${id} on GitHub. It may wait for another mistake run first.`);
    let state: { status: string; conclusion: string; url: string; jobs: { databaseId: number; name: string; conclusion: string; url: string }[] } | undefined;
    let failures = 0;
    while (state?.status !== 'completed') {
      await sleep(30_000);
      try {
        state = JSON.parse((await shLater('gh', ['run', 'view', String(id), '--json', 'status,conclusion,url,jobs'])).stdout);
        failures = 0;
      } catch (err) {
        if (++failures === 10) throw err;
      }
      const failed = state?.jobs.find((j) => /^(Plan|Part \d+)$/.test(j.name) && ['failure', 'timed_out'].includes(j.conclusion));
      if (failed) {
        // There is no result without it: GitHub stops the other parts (`fail-fast`), and nothing is left to wait for.
        over = true;
        throw new Error(`The run is red, there is no result: ${failed.name} failed.\n${await whyFailed(failed.databaseId)}\n${failed.url}`);
      }
    }
    over = true;
    if (state.conclusion !== 'success') {
      const red = state.jobs.filter((j) => j.conclusion !== 'success').map((j) => `${j.name}: ${j.conclusion}`);
      throw new Error(`The run is red, there is no result (${state.conclusion}). ${red.join(', ')}\n${state.url}`);
    }
    const target = path.join(out, `${module}-${runName}`);
    await shLater('gh', ['run', 'download', String(id), '-n', 'mistakes-result', '-D', target]);
    const file = path.join(target, 'result.json');
    console.log(`${summary(readResult(file))}\nResult: ${file}`);
    return 0;
  } catch (err) {
    // Ctrl-C also ends the `git` or `gh` that is running, which throws before the signal is heard here.
    await sleep(100);
    if (stopping) await new Promise(() => {}); // the handler of the signal ends the process
    // Not cancelled here: `gh` may only have failed for a while, and the run still brings its result.
    if (!over) console.error(id ? `Run ${id} goes on on GitHub. Cancel it with: gh run cancel ${id}` : `If GitHub started a run, it goes on. ${byHand}`);
    throw err;
  } finally {
    await removeTag();
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const at = args.indexOf('--out');
  const out = at >= 0 ? args.splice(at, 2)[1] : path.join(os.tmpdir(), 'digestgram-mistakes');
  const [command, ...rest] = args;
  if (command === 'new-tests' && rest[0]) {
    const flags = rest.slice(1);
    const at = flags.indexOf('--minutes');
    const minutes = at >= 0 ? Number(flags.splice(at, 2)[1]) : 5;
    if (flags.every((f) => f === '--all') && minutes > 0) {
      // Loaded here: it brings vitest and Stryker's parts with it, which the other commands don't need.
      return (await import('./mistakes/newTests.js')).newTests(rest[0], flags.length > 0, minutes);
    }
  }
  if (command === 'run' && rest[0] && out) return run(rest[0], rest.slice(1), path.resolve(out));
  if (command === 'list' && rest.length === 1) return list(readResult(rest[0]!)), 0;
  if (command === 'compare' && rest.length === 2) return compare(readResult(rest[0]!), readResult(rest[1]!));
  throw new Error(USE);
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 2;
}
