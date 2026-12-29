// `npm run typecheck`: the three runs of tsc, the check of the modules, the linter (what `npm run lint` runs), the
// check for unused code (knip, `knip.json`) and the guard of the lists of old problems, side by side. Red when any one of them is red; each one's output is printed in
// one piece when it ends.
import { spawn } from 'node:child_process';

const tsc = (project) => ['node_modules/typescript/bin/tsc', '--noEmit', ...(process.stdout.isTTY ? ['--pretty'] : []), '-p', `tsconfig.${project}.json`];
const lint = ['node_modules/oxlint/bin/oxlint', 'src', 'tests'];
const unused = ['node_modules/knip/bin/knip.js', '--check-suppressions', '--no-progress'];
const runs = [['scripts/check-modules.mjs'], ['scripts/check-lists.mjs'], lint, unused, tsc('server'), tsc('client'), tsc('tests')];

const codes = await Promise.all(runs.map((args) => new Promise((done) => {
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const said = [];
  child.stdout.on('data', (data) => said.push(data));
  child.stderr.on('data', (data) => said.push(data));
  child.on('close', (code, signal) => {
    process.stdout.write(Buffer.concat(said));
    // Such a run has no code and may have said nothing.
    if (signal) console.error(`✗ ${args.join(' ')} was stopped by ${signal}.`);
    done(code);
  });
})));
process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
