/**
 * Deliberate mistakes (#242): `npm run mistakes -- run <module> [source files]` starts a run on GitHub and fetches
 * its result, `list <result>` says what no test notices, `compare <first> <second>` is red when a mistake noticed
 * before isn't noticed any more. Exit: 0 fine, 1 red, 2 broken or wrongly called.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { counts, groups, isNoticed, match, place, readResult, summary, testName, type Result } from './mistakes/result.js';

const USE = `Use:
  npm run mistakes -- run <module> [source files] [--out <folder>]
  npm run mistakes -- list <result>
  npm run mistakes -- compare <first result> <second result>`;

const sh = (command: string, args: string[]) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function list(r: Result) {
  console.log(summary(r));
  const open = r.mistakes.filter((m) => !isNoticed(m));
  console.log(`\nNOT NOTICED (${open.length})`);
  for (const m of open) console.log(`  ${place(m)}${m.status === 'notReached' ? '  (no test reaches it)' : ''}`);
  const { same, notJudged, rest } = groups(r);
  console.log(`\nSAME SET: tests that notice exactly the same mistakes (${same.length} groups)`);
  same.forEach((g, i) => {
    console.log(`  group ${i + 1}, ${g.mistakes} ${g.mistakes === 1 ? 'mistake' : 'mistakes'}`);
    for (const t of g.tests) console.log(`    ${testName(r.tests[t]!)}`);
  });
  console.log(`\nNOT JUDGED: tests that noticed no mistake by name (${notJudged.length})`);
  for (const t of notJudged) console.log(`  ${testName(r.tests[t]!)}`);
  console.log(`\nREST: ${rest} tests`);
}

function compare(first: Result, second: Result): number {
  if (first.module !== second.module) throw new Error(`Not comparable: ${first.module} and ${second.module}.`);
  console.log(`first:  ${summary(first)}\nsecond: ${summary(second)}`);
  // A run of some files says nothing about the others.
  const asked = second.partial ? first.mistakes.filter((m) => second.sources.includes(m.file)) : first.mistakes;
  if (second.partial) console.log(`The second run covered only ${second.sources.join(', ')}: only those are compared.`);
  const { pairs, unmatched } = match(asked, second.mistakes);
  if (pairs.size === 0) throw new Error('Broken comparison: no mistake of the first result is in the second.');
  const lost = asked.filter((m) => isNoticed(m) && pairs.has(m) && !isNoticed(pairs.get(m)!));
  const alone = unmatched.filter(isNoticed);
  console.log(`${pairs.size} of ${asked.length} mistakes of the first are in the second.`);
  const names = new Set(second.tests.map(testName));
  console.log(`\nLOST: noticed in the first, not in the second (${lost.length})`);
  for (const m of lost) {
    const now = pairs.get(m)!;
    console.log(`  ${place(m)}${now.file === m.file && now.line === m.line ? '' : `  now ${now.file}:${now.line}`}`);
    for (const t of m.tests.map((i) => first.tests[i]!)) {
      const moved = second.tests.find((s) => s.name === t.name && s.file !== t.file);
      const where = names.has(testName(t)) ? 'still there' : moved ? `now in ${moved.file}` : 'gone';
      console.log(`    noticed before by ${testName(t)} (${where})`);
    }
    if (m.tests.length === 0) console.log(`    noticed before by ${m.status}${m.testFiles.length ? ` in ${m.testFiles.join(', ')}` : ''}`);
  }
  console.log(`\nNO COUNTERPART: noticed in the first, not found in the second; check by hand (${alone.length})`);
  for (const m of alone) console.log(`  ${place(m)}`);
  const three = (r: Result) => {
    const { same, notJudged, rest } = groups(r);
    return `${same.reduce((n, g) => n + g.tests.length, 0)} same set in ${same.length} groups, ${notJudged.length} not judged, ${rest} rest`;
  };
  console.log(`\nTests, first: ${three(first)}. Second: ${three(second)}. \`list\` names them.`);
  console.log(`Not noticed: ${counts(first).all - counts(first).noticed} in the first, ${counts(second).all - counts(second).noticed} in the second.`);
  console.log(lost.length ? `\nRED: ${lost.length} mistakes are no longer noticed.` : `\nGREEN: every matched mistake noticed before is still noticed.`);
  return lost.length ? 1 : 0;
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
  const name = [`${stamp}-${commit.slice(0, 8)}`, ...inside].join(',');
  if (Buffer.byteLength(name) > 240) throw new Error('Too many source files for one tag name: name fewer, or none for the whole module.');
  const tag = `mistakes/${module}/${name}`;

  let pushed = true;
  const removeTag = () => {
    if (!pushed) return;
    pushed = false;
    try {
      sh('git', ['tag', '-d', tag]); // here only if a fetch of this repo took it while the run lasted
    } catch {
      // There is none.
    }
    try {
      sh('git', ['push', 'origin', `:refs/tags/${tag}`]);
      console.log(`Removed the tag ${tag} on GitHub.`);
    } catch (err) {
      let there = true;
      try {
        there = sh('git', ['ls-remote', 'origin', `refs/tags/${tag}`]) !== '';
      } catch {
        // Not reachable: say so below.
      }
      if (there) console.error(`COULD NOT REMOVE the tag on GitHub. Remove it with: git push origin :refs/tags/${tag}\n${(err as Error).message}`);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      removeTag();
      process.exit(130);
    });
  }

  try {
    console.log(`Pushing ${commit.slice(0, 8)} as tag ${tag}. It and the commits below it become public.`);
    sh('git', ['push', 'origin', `${commit}:refs/tags/${tag}`]);
    let id: number | undefined;
    for (let i = 0; i < 36 && !id; i++) {
      await sleep(5000);
      const runs: { databaseId: number; headBranch: string }[] = JSON.parse(sh('gh', ['run', 'list', '--commit', commit, '--json', 'databaseId,headBranch']));
      id = runs.find((r) => r.headBranch === tag)?.databaseId;
    }
    if (!id) throw new Error('GitHub started no run for the tag within three minutes.');
    console.log(`Run ${id} on GitHub. It may wait for another mistake run first.`);
    let state: { status: string; conclusion: string; url: string; jobs: { name: string; conclusion: string }[] } | undefined;
    let failures = 0;
    while (state?.status !== 'completed') {
      await sleep(30_000);
      try {
        state = JSON.parse(sh('gh', ['run', 'view', String(id), '--json', 'status,conclusion,url,jobs']));
        failures = 0;
      } catch (err) {
        if (++failures === 10) throw err;
      }
    }
    if (state.conclusion !== 'success') {
      const red = state.jobs.filter((j) => j.conclusion !== 'success').map((j) => `${j.name}: ${j.conclusion}`);
      throw new Error(`The run is red, there is no result (${state.conclusion}). ${red.join(', ')}\n${state.url}`);
    }
    const target = path.join(out, `${module}-${stamp}-${commit.slice(0, 8)}`);
    sh('gh', ['run', 'download', String(id), '-n', 'mistakes-result', '-D', target]);
    const file = path.join(target, 'result.json');
    console.log(`${summary(readResult(file))}\nResult: ${file}`);
    return 0;
  } finally {
    removeTag();
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const at = args.indexOf('--out');
  const out = at >= 0 ? args.splice(at, 2)[1] : path.join(os.tmpdir(), 'digestgram-mistakes');
  const [command, ...rest] = args;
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
