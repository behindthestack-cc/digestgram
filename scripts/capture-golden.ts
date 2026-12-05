/**
 * Writes the golden oracle files in tests/golden/ by running the golden test in capture mode.
 *
 *   npx tsx scripts/capture-golden.ts
 *
 * Run it only on purpose, against code whose behaviour is the one to pin. `npm test` and CI
 * never set CAPTURE_GOLDEN.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['vitest', 'run', 'tests/run.golden.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, CAPTURE_GOLDEN: '1' },
});
process.exit(result.status ?? 1);
