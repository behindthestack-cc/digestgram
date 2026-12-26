/**
 * Runs the thirteen golden suites (the files listed in the vitest call below) in capture mode.
 * Writes the golden oracle files in tests/golden/ (the expansion gate) and tests/golden/digest-readers/
 * (the requests to the readers and the writer) and tests/golden/digest-readers-run/ (their run stats and events) by running the golden tests in capture mode.
 *
 *   npx tsx scripts/capture-golden.ts
 *
 * and tests/golden/run-ledger/ (the run row phase by phase, cancel requests, failures)
 * and tests/golden/walk/ (the walk's Telegram call log, posts, verdicts and edges)
 * and tests/golden/run-record/ (the row and events of every kind of run, word for word, as the database gets them)
 * and tests/golden/structured-chat/ (the structured chat call sites: requests, results and console lines per upstream reply)
 * and tests/golden/real-projects/ (Jev's request, the readers' prompts, the gateway request bodies and the writer prompts for the two real local projects, the `*.new-shape.json` goldens of the brief-routed input and prompts, and the writer's system prompt per digest language).
 *
 * Run it only on purpose, against code whose behaviour is the one to pin. `npm test` and CI
 * never set CAPTURE_GOLDEN.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['vitest', 'run', 'tests/run.golden.test.ts', 'tests/digestReaders.golden.test.ts', 'tests/digestReaders.run.golden.test.ts', 'tests/run.ledger.golden.test.ts', 'tests/run.ledger.render.golden.test.ts', 'tests/walk.golden.test.ts', 'tests/structuredChat.golden.test.ts', 'tests/realProjects.oracle.test.ts', 'tests/briefRouting.test.ts', 'tests/writer.oracle.test.ts', 'tests/writer.language.test.ts', 'tests/gateway.oracle.test.ts', 'tests/runRecord.golden.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, CAPTURE_GOLDEN: '1' },
});
process.exit(result.status ?? 1);
