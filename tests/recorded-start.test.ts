import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { conversions } from '../src/server/db/conversions.js';
import { appVersion } from '../src/server/version.js';
import { buildFrozenDb, FROZEN_VERSION_0_SQL } from './helpers/frozenDb.js';
import { freePort } from './helpers/serverProcess.js';

/**
 * What the start of the server prints, compared with what v0.3.1 printed. Kept apart from the
 * recorded answers of the API, because a later version may change the start on purpose.
 */

const RECORDED = path.join(process.cwd(), 'tests', 'recorded', 'start');

/** Node's own warnings differ between Node versions and are not the app's. */
const nodeWarning = /^\((node:\d+\) \w*Warning|Use `node --trace-warnings).*\n/gm;

let child: ChildProcess | undefined;

/** Starts the server on `data`, stops it once it has said where it runs, and returns what it printed. */
async function start(data: string): Promise<string> {
  const port = await freePort();
  const config = path.join(data, 'config.yaml');
  fs.writeFileSync(
    config,
    JSON.stringify({
      server: { port, publicDir: path.join(data, 'no-client') },
      storage: { dbPath: path.join(data, 'data', 'digestgram.sqlite'), sessionPath: path.join(data, 'data', 'telegram.session') },
    }),
  );
  // No .env and no keys, whatever the machine has.
  const env: NodeJS.ProcessEnv = { ...process.env, CONFIG_PATH: config, DOTENV_CONFIG_PATH: path.join(data, 'no.env') };
  for (const name of ['TELEGRAM_API_ID', 'TELEGRAM_API_HASH', 'TELEGRAM_PHONE', 'OPENROUTER_API_KEY']) delete env[name];

  const server = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { env });
  child = server;
  let stdout = '';
  let stderr = '';
  server.stdout.on('data', (chunk) => {
    stdout += chunk;
    if (/^ {2}config {3}: .*\n/m.test(stdout)) server.kill('SIGTERM');
  });
  server.stderr.on('data', (chunk) => (stderr += chunk));
  const code = await new Promise((resolve) => server.on('close', resolve));
  expect(code, stderr).toBe(0);
  return `--- stdout\n${stdout}--- stderr\n${stderr.replace(nodeWarning, '')}`
    .replaceAll(data, '<data>')
    .replaceAll(`:${port}`, ':<port>')
    .replace(`Digestgram ${appVersion()} `, 'Digestgram <version> ');
}

describe('the start of the server', () => {
  let data: string;
  beforeEach(() => {
    data = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-start-'));
  });
  afterEach(() => {
    child?.kill('SIGKILL'); // still there when a start did not print what was waited for
    fs.rmSync(data, { recursive: true, force: true });
  });

  const recorded = (name: string) => fs.readFileSync(path.join(RECORDED, name), 'utf8');

  it('prints what it printed on a new data directory', { timeout: 30_000 }, async () => {
    expect(await start(data)).toBe(recorded('new.txt'));
  });

  it('adds only the conversion lines on an existing data directory, and only at its first start', { timeout: 60_000 }, async () => {
    const frozen = buildFrozenDb(data, FROZEN_VERSION_0_SQL);
    frozen.close(); // closing writes the -wal file into the database, as a stopped server leaves it
    fs.mkdirSync(path.join(data, 'data'));
    fs.renameSync(frozen.file, path.join(data, 'data', 'digestgram.sqlite'));
    const dir = '<data>/data';
    const db = `${dir}/digestgram.sqlite`;
    // Also over several versions it is one conversion, with one backup.
    const conversion = [
      `Converting the database at ${db} from version 0 to ${conversions.length}.`,
      `  backup     : ${dir}/digestgram.v0-<time>.backup.sqlite`,
      `  to go back : stop the app, move ${db} into another folder, together with ${db}-wal and ${db}-shm if they are there, copy the backup to ${db}, then start the older version.`,
      `Converted the database to version ${conversions.length}.`,
    ];

    const first = (await start(data)).replace(/\.v0-\d{8}T\d{6}Z\.backup\./, '.v0-<time>.backup.');
    expect(first).toBe(recorded('existing.txt').replace('--- stdout\n', `--- stdout\n${conversion.join('\n')}\n`));

    expect(await start(data)).toBe(recorded('existing.txt'));
  });
});
