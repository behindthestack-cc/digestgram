// `node scripts/check-lists.mjs [<commit>]`, part of `npm run typecheck`: the lists of old problems may only get
// shorter. Without a commit it compares with main. Red when a rule's number went up, when a listed file is gone, or
// when it can't compare.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// From another folder it would find no list and be green.
process.chdir(path.join(import.meta.dirname, '..'));

const lists = [
  // {file: {rule: {count}}}
  { list: 'oxlint-suppressions.json', settings: '.oxlintrc.json', files: (json) => json, count: ({ count }) => count },
  // {suppressions: {file: {type: {name: {}}}}}
  { list: '.knip-suppressions.json', settings: 'knip.json', files: (json) => json.suppressions, count: (names) => Object.keys(names).length },
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();
const hasCommit = (commit) => { try { git('cat-file', '-e', `${commit}^{commit}`); return true; } catch { return false; } };

/** The commit to compare with. GitHub's copy holds only the pushed branch, so main is fetched there. */
function base(commit) {
  if (commit !== undefined) {
    if (!hasCommit(commit)) throw new Error(`There is no commit "${commit}" here.`);
    return commit;
  }
  if (!hasCommit('origin/main')) {
    const shallow = git('rev-parse', '--is-shallow-repository') === 'true';
    try {
      git('fetch', '--no-tags', ...(shallow ? ['--depth=1'] : []), 'origin', '+refs/heads/main:refs/remotes/origin/main');
    } catch (error) {
      throw new Error(`main is missing here and can't be fetched:\n${error.stderr}`);
    }
  }
  return 'origin/main';
}

/** The files on a list, and the number of old problems per rule. */
function read({ files, count }, name, text) {
  try {
    const listed = files(JSON.parse(text));
    const sums = new Map();
    for (const rules of Object.values(listed)) {
      for (const [rule, entry] of Object.entries(rules)) {
        const number = count(entry);
        if (!Number.isInteger(number)) throw new Error(`the count of ${rule} is not a number`);
        sums.set(rule, (sums.get(rule) ?? 0) + number);
      }
    }
    return { listed: Object.keys(listed), sums };
  } catch (error) {
    throw new Error(`${name} can't be read: ${error.message}. The README says under "Tests" how to write a list again.`);
  }
}

try {
  const against = base(process.argv[2]);
  for (const tool of lists) {
    const { list, settings } = tool;
    if (!fs.existsSync(list)) continue;
    const now = read(tool, list, fs.readFileSync(list, 'utf8'));
    // oxlint stays green for the entry of a deleted file.
    const gone = now.listed.filter((file) => !fs.existsSync(file));
    for (const file of gone) console.error(`✗ ${list}: ${file} is gone. Take it off the list, or write the list again if the file moved. The README says under "Tests" how.`);
    if (gone.length) process.exitCode = 1;
    // Not `cat-file -e`: that also says no when git can't read the commit's files, and a no is accepted below.
    const there = git('ls-tree', '--name-only', against, '--', list, settings).split('\n');
    // A list is new only together with its tool, so this ends once both are merged.
    if (!there.includes(list) && !there.includes(settings)) {
      console.log(`check-lists: ${list} is accepted as it is: ${against} has neither it nor ${settings}.`);
      continue;
    }
    const before = there.includes(list) ? read(tool, `${against}:${list}`, git('show', `${against}:${list}`)).sums : new Map();
    const up = [...now.sums].filter(([rule, count]) => count > (before.get(rule) ?? 0));
    for (const [rule, count] of up) console.error(`✗ ${list}: ${rule} went from ${before.get(rule) ?? 0} to ${count} since ${against}. Fix the new problem instead of putting it on the list. If the list of ${against} got shorter meanwhile, merge that in.`);
    if (up.length) process.exitCode = 1;
    else if (!gone.length) console.log(`check-lists: ${list}: no rule has more old problems than at ${against}.`);
  }
} catch (error) {
  console.error(`✗ check-lists: ${error.message}`);
  process.exitCode = 1;
}
