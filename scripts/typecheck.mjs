// `npm run typecheck`: the three runs of tsc and the check of the modules, side by side. Red when any one of them
// is red; each one's output is printed in one piece when it ends.
import { spawn } from 'node:child_process';

const tsc = (project) => ['node_modules/typescript/bin/tsc', '--noEmit', ...(process.stdout.isTTY ? ['--pretty'] : []), '-p', `tsconfig.${project}.json`];
const runs = [['scripts/check-modules.mjs'], tsc('server'), tsc('client'), tsc('tests')];

const codes = await Promise.all(runs.map((args) => new Promise((done) => {
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const said = [];
  child.stdout.on('data', (data) => said.push(data));
  child.stderr.on('data', (data) => said.push(data));
  // The code is null for a run that was killed, which is red too.
  child.on('close', (code) => {
    process.stdout.write(Buffer.concat(said));
    done(code);
  });
})));
process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
