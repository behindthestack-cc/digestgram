/**
 * Writes down what the app answers on a database: every route that reads stored data, the
 * replay of every run, and what a run answers once its digest was deleted.
 *
 *   npx tsx scripts/record-answers.ts <database file> <output folder>
 *
 * The given file is never opened. It is copied, with its -wal file, to a throwaway folder, and
 * the app works on the copy. Recording one database before and after a change and comparing
 * the two folders shows whether users see the same.
 *
 * It runs on databases that a later version converts when it opens them, so it knows no table
 * and no SQL: only CONFIG_PATH and the config file, `buildApp`, `getDb` and the replay.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

/** What config/config.yaml and .env could put into an answer; the recorder takes none of it. */
const SECRET_ENV = ['TELEGRAM_API_ID', 'TELEGRAM_API_HASH', 'TELEGRAM_PHONE', 'OPENROUTER_API_KEY'];

/** More than any list holds, so that a limit of this cuts nothing. */
const EVERYTHING = 1_000_000;

const STAGES = ['all', 'prefilter', 'jev', 'llm'] as const;

interface Answer {
  status?: number;
  type?: string;
  body?: unknown;
  /** The url in the same file that was answered identically. */
  sameAs?: string;
}

/** The answers of one output file, by url. */
class Book {
  private readonly answers: Record<string, Answer> = {};
  private readonly seen = new Map<string, string>();

  constructor(private readonly app: FastifyInstance) {}

  add(key: string, answer: Answer): void {
    const text = JSON.stringify(answer);
    const first = this.seen.get(text);
    if (first === undefined) this.seen.set(text, key);
    this.answers[key] = first === undefined ? answer : { sameAs: first };
  }

  /** Asks the app, writes the answer down and returns its body. */
  async get(url: string): Promise<any> {
    const res = await this.app.inject({ method: 'GET', url });
    const type = String(res.headers['content-type'] ?? '');
    const body = type.startsWith('application/json') ? res.json() : res.payload;
    // A page is kept line by line, so that a difference shows where it is.
    this.add(`GET ${url}`, { status: res.statusCode, type, body: typeof body === 'string' ? body.split('\n') : body });
    return body;
  }

  /** The event stream never ends: what it sends at once is the stored events. */
  async events(url: string): Promise<any[]> {
    const res = await this.app.inject({ method: 'GET', url, payloadAsStream: true });
    // The handler wrote every stored event before the response came back here.
    let sent = '';
    const stream = res.stream();
    for (let chunk = stream.read(); chunk !== null; chunk = stream.read()) sent += String(chunk);
    // Ends the handler's ping timer and its subscription.
    (res.raw.res as unknown as { req: { emit(event: string): void } }).req.emit('close');
    const events = sent
      .split('\n\n')
      .filter((block) => block.startsWith('data: '))
      .map((block) => JSON.parse(block.slice('data: '.length)));
    this.add(`GET ${url}`, { status: res.statusCode, type: String(res.headers['content-type']), body: events });
    return events;
  }

  write(file: string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${layout(this.answers, 0)}\n`);
  }
}

/** JSON with one post, channel, run or event to a line. */
function layout(value: unknown, depth: number): string {
  if (depth >= 4 || value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const pad = '  '.repeat(depth + 1);
  const end = '  '.repeat(depth);
  const array = Array.isArray(value);
  const lines = array
    ? value.map((v) => `${pad}${layout(v, depth + 1)}`)
    : Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${pad}${JSON.stringify(k)}: ${layout(v, depth + 1)}`);
  const [open, close] = array ? ['[', ']'] : ['{', '}'];
  return lines.length === 0 ? `${open}${close}` : `${open}\n${lines.join(',\n')}\n${end}${close}`;
}

/** The limits that fall between two posts of the same date: the first such place and the last. */
function tieCuts(posts: { date: number }[]): number[] {
  const cuts = posts.flatMap((p, i) => (i > 0 && posts[i - 1]!.date === p.date ? [i] : []));
  return cuts.length === 0 ? [] : [...new Set([cuts[0]!, cuts[cuts.length - 1]!])];
}

async function recordPosts(book: Book, runId: string, channelIds: string[]): Promise<void> {
  const base = `/api/runs/${runId}/posts`;
  await book.get(base);
  await book.get(`${base}?stage=unknown`);
  for (const stage of STAGES) {
    await book.get(`${base}?stage=${stage}`);
    const posts = (await book.get(`${base}?stage=${stage}&limit=${EVERYTHING}`)).posts ?? [];
    for (const limit of tieCuts(posts)) await book.get(`${base}?stage=${stage}&limit=${limit}`);
    if (stage === 'all') {
      const n = posts.length;
      for (const limit of ['0', '1', '-1', '', '1.5', 'abc', `${Math.max(n - 1, 0)}`, `${n}`, `${n + 1}`]) {
        await book.get(`${base}?limit=${limit}`);
      }
    }
  }
  for (const channel of [...channelIds, 'unknown', '']) {
    const at = `${base}?channel=${encodeURIComponent(channel)}`;
    await book.get(at);
    for (const stage of STAGES) {
      const posts = (await book.get(`${at}&stage=${stage}&limit=${EVERYTHING}`)).posts ?? [];
      for (const limit of tieCuts(posts)) await book.get(`${at}&stage=${stage}&limit=${limit}`);
    }
  }
}

type Replay = typeof import('../src/server/pipeline/replay.js').replayWriterInput;

async function recordRun(book: Book, runId: string, replay: Replay): Promise<void> {
  const base = `/api/runs/${runId}`;
  await book.get(base);
  const { channels = [] } = await book.get(`${base}/channels`);
  const events = await book.events(`${base}/events`);
  const middle = events[Math.floor(events.length / 2)]?.id ?? 1;
  for (const after of [middle, events.at(-1)?.id ?? 1, -1, 'abc']) await book.events(`${base}/events?after=${after}`);
  await recordPosts(book, runId, channels.map((c: { tgId: string }) => c.tgId).sort());
  // Of a running run too: a later start may mark it failed, and only its status should differ then.
  book.add('replay', await replay(runId).then(
    (body) => ({ body }),
    (err: Error) => ({ body: { error: err.message } }),
  ));
}

const fileName = (id: string) => `${id.replace(/[^\w-]/g, '_')}.json`;

async function recordAll(app: FastifyInstance, replay: Replay, out: string): Promise<void> {
  const projects = new Book(app);
  const { projects: listed } = await projects.get('/api/projects');
  const runIds = new Set<string>();
  const digests = new Map<string, { id: string; runId: string }>();
  for (const { id } of listed) {
    const one = await projects.get(`/api/projects/${id}`);
    for (const run of one.runs) runIds.add(run.id);
  }
  await projects.get('/api/projects/unknown');
  await projects.get('/api/settings');
  await projects.get('/api/secrets/mask');
  projects.write(path.join(out, 'projects.json'));

  const lists = new Book(app);
  const queries = ['', ...listed.map((p: { id: string }) => `?projectId=${p.id}`), '?projectId=', '?projectId=unknown'];
  for (const query of queries) {
    for (const run of (await lists.get(`/api/runs${query}`)).runs) runIds.add(run.id);
    for (const digest of (await lists.get(`/api/digests${query}`)).digests) digests.set(digest.id, digest);
  }
  lists.write(path.join(out, 'lists.json'));

  for (const id of [...digests.keys(), 'unknown']) {
    const book = new Book(app);
    await book.get(`/api/digests/${id}`);
    await book.get(`/api/digests/${id}/html`);
    book.write(path.join(out, 'digests', fileName(id)));
  }

  for (const id of [...runIds, 'unknown']) {
    const book = new Book(app);
    await recordRun(book, id, replay);
    book.write(path.join(out, 'runs', fileName(id)));
  }

  // Last, because it changes the (copied) database: what a run answers once its digest is gone.
  const after = path.join(out, 'after-digest-delete');
  const deleted = [...digests.values()].filter((d) => runIds.has(d.runId));
  for (const { id } of deleted) await app.inject({ method: 'DELETE', url: `/api/digests/${id}` });
  const gone = new Book(app);
  for (const { id } of deleted) {
    await gone.get(`/api/digests/${id}`);
    await gone.get(`/api/digests/${id}/html`);
  }
  for (const query of queries) await gone.get(`/api/digests${query}`);
  await gone.get('/api/projects');
  gone.write(path.join(after, 'lists.json'));
  for (const { runId } of deleted) {
    const book = new Book(app);
    await recordRun(book, runId, replay);
    book.write(path.join(after, 'runs', fileName(runId)));
  }
}

let used = false;

/**
 * Records `databaseFile` into the folder `out`, which must be new or empty. Once per process:
 * the app opens one database and keeps it.
 */
export async function record(databaseFile: string, out: string): Promise<void> {
  if (used) throw new Error('record() works once per process: the app keeps the first database it opened.');
  used = true;
  if (!fs.statSync(databaseFile, { throwIfNoEntry: false })?.isFile()) throw new Error(`No database file at ${databaseFile}.`);
  if (fs.existsSync(out) && fs.readdirSync(out).length > 0) throw new Error(`The output folder ${out} is not empty.`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-record-'));
  const env = new Map(['CONFIG_PATH', ...SECRET_ENV].map((name) => [name, process.env[name]]));
  try {
    const copy = path.join(tmp, 'database.sqlite');
    fs.copyFileSync(databaseFile, copy);
    if (fs.existsSync(`${databaseFile}-wal`)) fs.copyFileSync(`${databaseFile}-wal`, `${copy}-wal`);
    for (const name of SECRET_ENV) delete process.env[name];
    // Everything but the paths is the app's own default, so no local config.yaml shows in an answer.
    process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
    fs.writeFileSync(
      process.env.CONFIG_PATH,
      JSON.stringify({ storage: { dbPath: copy, sessionPath: path.join(tmp, 'telegram.session') } }),
    );

    const { getDb } = await import('../src/server/db.js');
    const { buildApp } = await import('../src/server/api.js');
    const { replayWriterInput } = await import('../src/server/pipeline/replay.js');
    getDb(); // opens the copy and brings it up to date
    const app = buildApp();
    // Odd limits make the app answer 500 and log it. The answer is recorded, so the log is noise.
    const logError = console.error;
    console.error = (...args: unknown[]) => void (args[0] === '[api]' || logError(...args));
    try {
      await recordAll(app, replayWriterInput, out);
    } finally {
      console.error = logError;
      await app.close();
      getDb().close();
    }
  } finally {
    for (const [name, value] of env) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [databaseFile, out] = process.argv.slice(2);
  if (!databaseFile || !out) {
    console.error('Usage: npx tsx scripts/record-answers.ts <database file> <output folder>');
    process.exit(1);
  }
  record(databaseFile, out).then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
