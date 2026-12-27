// npm run test:changed [-- --list] [--anyway] [file ...]: runs the tests that a change can affect.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createVitest } from 'vitest/node';

const args = process.argv.slice(2);
const git = (...rest) => execFileSync('git', [...rest, '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
let changed = args.filter((a) => !a.startsWith('--')).map((a) => path.relative('.', a));
for (const file of changed) if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`${file} is not a file.`);
if (!changed.length) changed = [...git('diff', '--name-only', '--no-renames', 'origin/main'), ...git('ls-files', '--others', '--exclude-standard')];

// A stored snapshot of vitest stands for the test it belongs to.
const vitest = await createVitest('test', { watch: false, related: changed.map((file) => path.resolve(file.replace(/__snapshots__\/(.*)\.snap$/, '$1'))) });
const all = (await vitest.globTestSpecifications()).map((spec) => spec.moduleId);
const related = new Set((await vitest.getRelevantTestSpecifications()).map((spec) => spec.moduleId));
await vitest.close();

/** The text of a file and of every helper under tests/ that it imports, directly or through others. */
function texts(file, seen = new Map()) {
  if (seen.has(file)) return seen;
  const text = fs.readFileSync(file, 'utf8');
  // path.join(root, 'tests', 'golden') names the same folder as 'tests/golden'.
  seen.set(file, text.replace(/['"], *['"]/g, '/'));
  for (const [, name] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const base = path.resolve(path.dirname(file), name);
    const stem = base.replace(/\.js$/, '');
    const found = [base, `${stem}.ts`, `${stem}.tsx`].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
    if (found?.startsWith(path.resolve('tests') + path.sep)) texts(found, seen);
  }
  return seen;
}

const serverChanged = changed.some((file) => /^(src\/server|src\/shared|scripts)\//.test(file));
// Stored files, and the helpers of the tests: a started process gets some of them by their name.
const readByName = changed.filter((file) => file.startsWith('tests/helpers/') || !/\.([cm]?[jt]s|[jt]sx)$/.test(file));
/** Whether a text holds the name of the file as a string or the end of one. A comment that mentions it doesn't count. */
const names = (text, file) => ["'", '"', '`'].some((quote) => text.includes(path.basename(file) + quote));
// Not `unzip` or `git`, which run none of our code.
const startsNode = /\bprocess\.execPath\b|\bfork\(|['"](node|tsx)['"]/;
const folders = /['"`](?:\.\.\/)*((?:src|scripts|tests\/[\w.-]+)(?:\/[\w.-]+)*)\/?['"`]/g;
const namesFolderOf = (text, files) => [...text.matchAll(folders)].some(([, folder]) => files.some((file) => file.startsWith(`${folder}/`)));
const chosen = all.filter((test) => related.has(test) || [...texts(test).values()].some((text) =>
  (serverChanged && startsNode.test(text))
  || readByName.some((file) => names(text, file))
  || namesFolderOf(text, /\breaddir(Sync)?\b/.test(text) ? changed : readByName))).map((test) => path.relative('.', test)).sort();

console.log(`Changed files: ${changed.length}. Test files chosen: ${chosen.length} of ${all.length}.`);
if (args.includes('--list')) console.log(chosen.join('\n'));
else if (!chosen.length) console.log('Nothing ran: no test imports or names what changed. The README says under "Tests" what this can\'t see.');
else if (chosen.length > all.length / 4 && !args.includes('--anyway')) {
  console.log('Nothing ran: that is more than a quarter, so the full run (npm test) is the better choice. To run the chosen ones all the same, add -- --anyway.');
  process.exitCode = 1;
} else process.exitCode = spawnSync('npx', ['vitest', 'run', ...chosen], { stdio: 'inherit' }).status ?? 1;
