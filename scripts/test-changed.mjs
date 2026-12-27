// npm run test:changed [-- --list] [--anyway] [file ...]: runs the tests that a change can affect.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createVitest } from 'vitest/node';

const args = process.argv.slice(2);
const git = (...rest) => execFileSync('git', ['-c', 'core.quotepath=false', ...rest], { encoding: 'utf8' }).split('\n').filter(Boolean);
let changed = args.filter((a) => !a.startsWith('--')).map((a) => path.relative('.', a));
if (!changed.length) changed = [...git('diff', '--name-only', '--no-renames', 'origin/main'), ...git('ls-files', '--others', '--exclude-standard')];

const vitest = await createVitest('test', { watch: false, related: changed.map((file) => path.resolve(file)) });
const all = (await vitest.globTestSpecifications()).map((spec) => spec.moduleId);
const related = new Set((await vitest.getRelevantTestSpecifications()).map((spec) => spec.moduleId));
await vitest.close();

/** The text of a file and of every helper under tests/ that it imports, directly or through others. */
function texts(file, seen = new Map()) {
  if (seen.has(file)) return seen;
  const text = fs.readFileSync(file, 'utf8');
  seen.set(file, text);
  for (const [, name] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const base = path.resolve(path.dirname(file), name);
    const stem = base.replace(/\.js$/, '');
    const found = [base, `${stem}.ts`, `${stem}.tsx`].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
    if (found?.startsWith(path.resolve('tests') + path.sep)) texts(found, seen);
  }
  return seen;
}

const serverChanged = changed.some((file) => /^(src\/server|src\/shared|scripts)\//.test(file));
const names = changed.filter((file) => !/\.([cm]?[jt]s|[jt]sx)$/.test(file)).map((file) => path.basename(file));
const startsProcess = /\b(spawn|spawnSync|fork|execFile|execFileSync)\b|\bmain\.ts\b/;
const sourceFolder = /['"`](?:\.\.\/)*((?:src|scripts)(?:\/[\w-]+)*)\/?['"`]/g;
const readsChanged = (text) => /\breaddir(Sync)?\b/.test(text) && [...text.matchAll(sourceFolder)].some(([, folder]) => changed.some((file) => file.startsWith(`${folder}/`)));
const chosen = all.filter((test) => {
  if (related.has(test)) return true;
  const read = [...texts(test).values()];
  return (serverChanged && read.some((t) => startsProcess.test(t))) || names.some((name) => read.some((t) => t.includes(name))) || read.some(readsChanged);
}).map((test) => path.relative('.', test)).sort();

console.log(`Changed files: ${changed.length}. Test files chosen: ${chosen.length} of ${all.length}.`);
if (args.includes('--list')) console.log(chosen.join('\n'));
else if (chosen.length > all.length / 4 && !args.includes('--anyway')) console.log('That is more than a quarter: the full run (npm test) is the better choice. To run the chosen ones all the same, add -- --anyway.');
else if (chosen.length) process.exitCode = spawnSync('npx', ['vitest', 'run', ...chosen], { stdio: 'inherit' }).status ?? 1;
