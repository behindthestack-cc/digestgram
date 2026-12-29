// `node scripts/check-lists.mjs [<commit>]`, part of `npm run typecheck`: the lists of old problems may only get
// shorter. Without a commit it compares with main. Red when a rule's number went up, or when it can't compare.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const lists = [
  // {file: {rule: {count}}}
  { list: 'oxlint-suppressions.json', settings: '.oxlintrc.json',
    entries: (json) => Object.values(json).flatMap((rules) => Object.entries(rules).map(([rule, { count }]) => [rule, count])) },
  // {suppressions: {file: {type: {name: {}}}}}
  { list: '.knip-suppressions.json', settings: 'knip.json',
    entries: (json) => Object.values(json.suppressions).flatMap((types) => Object.entries(types).map(([type, names]) => [type, Object.keys(names).length])) },
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();
const has = (object) => { try { git('cat-file', '-e', object); return true; } catch { return false; } };

/** The commit to compare with. GitHub's copy holds only the pushed branch, so main is fetched there. */
function base(commit) {
  if (commit) {
    if (!has(`${commit}^{commit}`)) throw new Error(`There is no commit ${commit} here.`);
    return commit;
  }
  if (!has('origin/main^{commit}')) {
    const shallow = git('rev-parse', '--is-shallow-repository') === 'true';
    try {
      git('fetch', '--no-tags', ...(shallow ? ['--depth=1'] : []), 'origin', '+refs/heads/main:refs/remotes/origin/main');
    } catch (error) {
      throw new Error(`main is missing here and can't be fetched:\n${error.stderr}`);
    }
  }
  return 'origin/main';
}

/** The number of old problems per rule. */
function totals(entries, text) {
  const sums = new Map();
  for (const [rule, count] of entries(JSON.parse(text))) {
    if (!Number.isInteger(count)) throw new Error(`The count of ${rule} is not a number.`);
    sums.set(rule, (sums.get(rule) ?? 0) + count);
  }
  return sums;
}

try {
  const against = base(process.argv[2]);
  for (const { list, settings, entries } of lists) {
    if (!fs.existsSync(list)) continue;
    const now = totals(entries, fs.readFileSync(list, 'utf8'));
    const listed = has(`${against}:${list}`);
    // A list is new only together with its tool, so this ends once both are merged.
    if (!listed && !has(`${against}:${settings}`)) {
      console.log(`check-lists: ${list} is accepted as it is: ${against} has neither it nor ${settings}.`);
      continue;
    }
    const before = listed ? totals(entries, git('show', `${against}:${list}`)) : new Map();
    const up = [...now].filter(([rule, count]) => count > (before.get(rule) ?? 0));
    for (const [rule, count] of up) console.error(`✗ ${list}: ${rule} went from ${before.get(rule) ?? 0} to ${count} since ${against}. Fix the new problem instead of putting it on the list.`);
    if (up.length) process.exitCode = 1;
    else console.log(`check-lists: ${list}: no rule has more old problems than at ${against}.`);
  }
} catch (error) {
  console.error(`✗ check-lists: ${error.message}`);
  process.exitCode = 1;
}
