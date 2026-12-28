/**
 * Writes down what the app answers on a database: every route that reads stored data, the
 * replay of every run, and what is answered once digests and then projects were deleted.
 *
 *   npx tsx scripts/record-answers.ts <database file> <output folder> [--without-added-fields] [--parts]
 *
 * The given file is never opened. It is copied, with its -wal file, to a throwaway folder, and
 * the app works on the copy. Recording one database before and after a change and comparing
 * the two folders shows whether users see the same.
 *
 * With --parts, the routes of collections, selections, comparisons, deletion lists and what a
 * digest was made from are recorded too (tests/recorded/api-0.5.0/; a database from before them has
 * no such answers to compare).
 *
 * With --without-added-fields, the fields listed in tests/helpers/addedFields.ts are left out, as
 * the tests need it to compare with tests/recorded/, which was made before they were added.
 * A request listed there as refused today must be refused, and its answer of then is written.
 *
 * It runs with the code of older and newer versions, whose tables differ, so it knows no table
 * and no SQL: only CONFIG_PATH and the config file, `buildApp`, `getDb` and the replay.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { TakingOut } from '../tests/helpers/addedFields.js';

/** What config/config.yaml and .env could put into an answer; the recorder takes none of it. */
const SECRET_ENV = ['TELEGRAM_API_ID', 'TELEGRAM_API_HASH', 'TELEGRAM_PHONE', 'OPENROUTER_API_KEY'];

/** More than any list holds, so that a limit of this cuts nothing. */
const EVERYTHING = 1_000_000;

const STAGES = ['all', 'prefilter', 'jev', 'llm'] as const;

interface Answer {
  status?: number;
  type?: string;
  body?: unknown;
  /** The url that was answered identically: in the same file, or in the file named before it. */
  sameAs?: string;
}

/**
 * The answers of one output file, by url. Nothing is written twice: an answer given before is a
 * `sameAs`, and a post, event, run or digest that a list repeats is its id, which stands for the
 * last one written in full under that id. So every answer can still be told from the file.
 */
class Book {
  private readonly answers: Record<string, Answer> = {};
  private readonly seen: Map<string, string>;
  /** What was last written in full, by list and id. */
  private readonly written: Map<string, string>;

  /** With `before`, the same questions were asked for that file, and this one shows what differs. */
  constructor(
    private readonly app: FastifyInstance,
    private readonly file: string,
    before?: Book,
    readonly added: TakingOut | undefined = before?.added,
  ) {
    this.seen = new Map([...(before?.seen ?? [])].map(([text, url]) => [text, `${before!.file}: ${url}`]));
    this.written = new Map(before?.written);
  }

  add(key: string, given: Answer): void {
    const answer = this.added ? { ...given, body: this.added.takeOut(key, given.body) } : given;
    const text = JSON.stringify(answer);
    const first = this.seen.get(text);
    if (first === undefined) this.seen.set(text, key);
    this.answers[key] = first === undefined ? { ...answer, body: this.shorten(answer.body) } : { sameAs: first };
  }

  private shorten(body: unknown): unknown {
    const list = (name: string, items: any[]) =>
      items.map((item) => {
        if (item?.id === undefined) return item;
        const key = `${name} ${item.id}`;
        const text = JSON.stringify(item);
        if (this.written.get(key) === text) return item.id;
        this.written.set(key, text);
        return item;
      });
    if (Array.isArray(body)) return list('events', body);
    if (body === null || typeof body !== 'object') return body;
    return Object.fromEntries(Object.entries(body).map(([name, v]) => [name, Array.isArray(v) ? list(name, v) : v]));
  }

  /** Asks the app, writes the answer down and returns its body. */
  async get(url: string, instead: (given: Answer) => Answer = (given) => given): Promise<any> {
    const res = await this.app.inject({ method: 'GET', url });
    const type = String(res.headers['content-type'] ?? '');
    const body = type.startsWith('application/json') ? res.json() : res.payload;
    // A page is kept line by line, so that a difference shows where it is.
    this.add(`GET ${url}`, instead({ status: res.statusCode, type, body: typeof body === 'string' ? body.split('\n') : body }));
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
    // A refusal is not a stream.
    const refusal = res.statusCode === 200 ? undefined : (JSON.parse(sent) as unknown);
    const events = sent
      .split('\n\n')
      .filter((block) => block.startsWith('data: '))
      .map((block) => JSON.parse(block.slice('data: '.length)));
    const given: Answer = { status: res.statusCode, type: String(res.headers['content-type']), body: refusal ?? events };
    this.add(`GET ${url}`, this.added?.asBefore(url, given) ?? given);
    return events;
  }

  write(out: string): void {
    const file = path.join(out, this.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${layout(this.answers, 0)}\n`);
  }
}

/** JSON with one post, channel, run or event to a line; a list of nothing but their numbers is one line. */
function layout(value: unknown, depth: number): string {
  if (depth >= 4 || value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value) && value.every((v) => typeof v === 'number')) return JSON.stringify(value);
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

async function recordPosts(book: Book, runId: string, listedChannels: string[]): Promise<void> {
  const base = `/api/runs/${runId}/posts`;
  await book.get(base);
  const all: { date: number; channelTgId: string }[] = (await book.get(`${base}?limit=${EVERYTHING}`)).posts;
  for (const stage of STAGES) {
    await book.get(`${base}?stage=${stage}`);
    const { posts } = await book.get(`${base}?stage=${stage}&limit=${EVERYTHING}`);
    for (const limit of tieCuts(posts)) await book.get(`${base}?stage=${stage}&limit=${limit}`);
  }
  // Without posts every other question has the same empty answer.
  if (all.length === 0) return;
  await book.get(`${base}?stage=unknown`);
  const n = all.length;
  for (const limit of ['0', '1', '-1', '', '1.5', 'abc', `${n - 1}`, `${n}`, `${n + 1}`]) {
    await book.get(`${base}?limit=${limit}`, (given) => book.added?.asBefore(`limit=${limit}`, given, all) ?? given);
  }
  // A post can name a channel that the run has no row for.
  const channelIds = new Set([...listedChannels, ...all.map((p) => p.channelTgId)]);
  for (const channel of [...[...channelIds].sort(), 'unknown', '']) {
    const at = `${base}?channel=${encodeURIComponent(channel)}`;
    await book.get(at);
    for (const stage of STAGES) {
      const { posts } = await book.get(`${at}&stage=${stage}&limit=${EVERYTHING}`);
      for (const limit of tieCuts(posts)) await book.get(`${at}&stage=${stage}&limit=${limit}`);
    }
  }
}

type Replay = typeof import('../src/server/pipeline/replay.js').replayWriterInput;

async function recordRun(book: Book, runId: string, replay: Replay): Promise<void> {
  const base = `/api/runs/${runId}`;
  await book.get(base);
  const { channels } = await book.get(`${base}/channels`);
  const events = await book.events(`${base}/events`);
  if (events.length > 0) {
    const middle = events[Math.floor(events.length / 2)].id;
    for (const after of [middle, events.at(-1).id, -1, 'abc']) await book.events(`${base}/events?after=${after}`);
  }
  await recordPosts(book, runId, channels.map((c: { tgId: string }) => c.tgId));
  // Of a running run too: a later start may mark it failed, and only its status should differ then.
  book.add('replay', await replay(runId).then(
    (body) => ({ body }),
    (err: Error) => ({ body: { error: err.message } }),
  ));
}

const fileName = (id: string) => `${id.replace(/[^\w-]/g, '_')}.json`;

/** The routes of the collections and selections, and what goes with them. Nothing here changes anything. */
async function recordParts(
  newBook: (file: string) => Book,
  out: string,
  projectIds: string[],
  digestIds: string[],
): Promise<void> {
  const made = newBook('parts/made-from.json');
  for (const id of [...digestIds, 'unknown']) await made.get(`/api/digests/${id}/made-from`);
  made.write(out);
  for (const projectId of projectIds) {
    const project = newBook(`parts/${fileName(projectId)}`);
    const { collections } = await project.get(`/api/projects/${projectId}/collections`);
    await project.get(`/api/projects/${projectId}/deletion`);
    await project.get(`/api/projects/${projectId}/walk-topic-cost`);
    project.write(out);
    for (const { id, selections } of collections as { id: string; selections: { id: string }[] }[]) {
      const book = newBook(`parts/collections/${fileName(id)}`);
      await book.get(`/api/collections/${id}`);
      await book.get(`/api/collections/${id}/posts?limit=${EVERYTHING}`);
      await book.get(`/api/collections/${id}/posts?q=tide&limit=3`);
      await book.get(`/api/collections/${id}/deletion`);
      book.write(out);
      for (const selection of selections) {
        const one = newBook(`parts/selections/${fileName(selection.id)}`);
        await one.get(`/api/selections/${selection.id}`);
        for (const stage of STAGES) await one.get(`/api/selections/${selection.id}/posts?stage=${stage}&limit=${EVERYTHING}`);
        await one.get(`/api/selections/${selection.id}/posts?limit=3`);
        await one.get(`/api/selections/${selection.id}/deletion`);
        one.write(out);
      }
      const compare = newBook(`parts/compare/${fileName(id)}`);
      for (const a of selections) {
        for (const b of selections) {
          if (a.id === b.id) continue;
          await compare.get(`/api/compare/${a.id}/${b.id}`);
          await compare.get(`/api/compare/${a.id}/${b.id}/posts?limit=${EVERYTHING}`);
        }
      }
      compare.write(out);
    }
  }
}

async function recordAll(app: FastifyInstance, replay: Replay, out: string, added?: TakingOut, parts = false): Promise<void> {
  const newBook = (file: string, before?: Book) => new Book(app, file, before, added);
  const projects = newBook('projects.json');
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
  projects.write(out);

  const lists = newBook('lists.json');
  const queries = ['', ...listed.map((p: { id: string }) => `?projectId=${p.id}`), '?projectId=', '?projectId=unknown'];
  for (const query of queries) {
    for (const run of (await lists.get(`/api/runs${query}`)).runs) runIds.add(run.id);
    for (const digest of (await lists.get(`/api/digests${query}`)).digests) digests.set(digest.id, digest);
  }
  lists.write(out);

  for (const id of [...digests.keys(), 'unknown']) {
    const book = newBook(`digests/${fileName(id)}`);
    await book.get(`/api/digests/${id}`);
    await book.get(`/api/digests/${id}/html`);
    book.write(out);
  }

  const runs = new Map<string, Book>();
  for (const id of [...runIds, 'unknown']) {
    const book = newBook(`runs/${fileName(id)}`);
    await recordRun(book, id, replay);
    book.write(out);
    runs.set(id, book);
  }

  if (parts) await recordParts(newBook, out, listed.map((p: { id: string }) => p.id), [...digests.keys()]);

  // From here on the (copied) database changes. First: what a run answers once its digest is gone.
  const deleted = [...digests.values()].filter((d) => runIds.has(d.runId));
  for (const { id } of deleted) await app.inject({ method: 'DELETE', url: `/api/digests/${id}` });
  const gone = newBook('after-digest-delete/lists.json');
  for (const { id } of deleted) {
    await gone.get(`/api/digests/${id}`);
    await gone.get(`/api/digests/${id}/html`);
  }
  for (const query of queries) await gone.get(`/api/digests${query}`);
  await gone.get('/api/projects');
  gone.write(out);
  for (const { runId } of deleted) {
    const book = newBook(`after-digest-delete/runs/${fileName(runId)}`, runs.get(runId));
    await recordRun(book, runId, replay);
    book.write(out);
  }

  // Then what is left when one project after the other is deleted, digests without a run included.
  for (const { id } of listed) {
    await app.inject({ method: 'DELETE', url: `/api/projects/${id}` });
    const left = newBook(`after-project-delete/${fileName(id)}`);
    for (const url of ['/api/projects', `/api/projects/${id}`, '/api/runs', '/api/digests']) await left.get(url);
    for (const { runId } of deleted) {
      for (const url of ['', '/channels', '/posts?limit=1']) await left.get(`/api/runs/${runId}${url}`);
    }
    left.write(out);
  }
}

let used = false;

/**
 * Records `databaseFile` into the folder `out`, which must be new or empty. Once per process:
 * the app opens one database and keeps it.
 */
export async function record(databaseFile: string, out: string, added?: TakingOut, parts = false): Promise<void> {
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
    // Up to 0.10.0 the app answers some odd limits with 500 and logs it. The answer is recorded, so the log is noise.
    const logError = console.error;
    console.error = (...args: unknown[]) => void (args[0] === '[api]' || logError(...args));
    try {
      await recordAll(app, replayWriterInput, out, added, parts);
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
  const [databaseFile, out, ...flags] = process.argv.slice(2);
  if (!databaseFile || !out || flags.some((f) => f !== '--without-added-fields' && f !== '--parts')) {
    console.error('Usage: npx tsx scripts/record-answers.ts <database file> <output folder> [--without-added-fields] [--parts]');
    process.exit(1);
  }
  const added = flags.includes('--without-added-fields')
    ? import('../tests/helpers/addedFields.js').then((list) => list.takingOut(flags.includes('--parts') ? list.ADDED_FIELDS_050 : list.ADDED_FIELDS, list.REFUSED))
    : Promise.resolve(undefined);
  added.then((takeOut) => record(databaseFile, out, takeOut, flags.includes('--parts'))).then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
