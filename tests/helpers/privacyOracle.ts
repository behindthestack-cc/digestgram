/**
 * The oracle for privacy (#119): after whatever the app did with comments, no name, username, phone
 * or account number of anybody the fake Telegram showed is anywhere, and neither is the key of a
 * collection or a hash outside the database. Later tickets call it after a judgement, an analysis
 * and an export; they add their places with `also`.
 *
 * What someone writes in the text of a comment is stored as written (ADR 0004), so the fake puts
 * none of its names into texts.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { format, inspect } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Identity } from './fake-comments-telegram.js';
import { unzip } from './unzip.js';

export interface Leak {
  /** Where it was found: 'file db.sqlite', 'table comments', 'GET /api/…', 'console', … */
  place: string;
  /** Who, and in which spelling. */
  what: string;
}

interface Needle {
  what: string;
  /** Text is looked for without regard to case; bytes as they are. */
  text?: string;
  bytes?: Buffer;
}

const digest = (algorithm: string, data: string | Buffer) => createHash(algorithm).update(data).digest();

/** Enough of a hash or a key to know somebody by, so one that was cut short is found as well. */
const PREFIX = 8;

/** The bytes SQLite stores an integer in: 1, 2, 3, 4, 6 or 8, big-endian; as a float; and as the id of a row. */
function storedBytes(n: bigint): Buffer[] {
  const width = [1, 2, 3, 4, 6, 8].find((w) => (n < 0n ? -n - 1n : n) < 1n << BigInt(w * 8 - 1))!;
  const big = Buffer.alloc(8);
  big.writeBigInt64BE(n);
  const little = Buffer.alloc(8);
  little.writeBigInt64LE(n);
  const float = Buffer.alloc(8);
  float.writeDoubleBE(Number(n));
  const spelled = [big.subarray(8 - width), big, little, float];
  if (n < 0n) return spelled;
  const rowId = [Number(n & 127n)];
  for (let rest = n >> 7n; rest > 0n; rest >>= 7n) rowId.unshift(Number(rest & 127n) | 128);
  return [...spelled, Buffer.from(rowId)];
}

function needlesOf(who: Identity): Needle[] {
  const out: Needle[] = [];
  const label = `${who.kind} ${who.id}`;
  const text = (spelling: string, value: string) => value && out.push({ what: `${spelling} of ${label}`, text: value.toLowerCase() });
  const bytes = (spelling: string, value: Buffer) => out.push({ what: `${spelling} of ${label}`, bytes: value });
  text('name', who.name);
  for (const part of who.name.split(' ')) text('part of the name', part);
  text('username', who.username);
  text('phone', who.phone);
  const n = BigInt(who.id);
  const marked = -(10n ** 12n + n);
  text('number', who.id);
  // Telegram's other spellings: the marked id of a channel, and hex.
  text('marked number', String(-marked));
  text('hex number', n.toString(16));
  for (const stored of [...storedBytes(n), ...storedBytes(marked)]) bytes('number as bytes', stored);
  // A plain hash, without the key: it can be undone by trying every number.
  const inputs = [who.id, `user:${who.id}`, `channel:${who.id}`, String(marked), storedBytes(n)[1]!, who.username, `@${who.username}`, who.name, who.phone];
  for (const input of inputs.filter((i) => i.length > 1)) {
    for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
      const hashed = digest(algorithm, input).subarray(0, PREFIX);
      bytes(`${algorithm} without a key`, hashed);
      text(`${algorithm} without a key in hex`, hashed.toString('hex'));
    }
  }
  return out;
}

/** The key of a collection and the hashes, which may be in the database and nowhere else. */
function needlesOfSecrets(database: string): Needle[] {
  const d = new DatabaseSync(database, { readOnly: true });
  try {
    const values = [
      ...d.prepare('SELECT key AS v FROM collection_keys').all(),
      ...d.prepare('SELECT hash AS v FROM commenters').all(),
    ].map((r) => Buffer.from(r.v as Uint8Array).subarray(0, PREFIX));
    // Base64 spells three bytes at a time, so its last letter depends on what comes after these eight.
    const base64 = (value: Buffer, spelling: 'base64' | 'base64url') => value.toString(spelling).replace(/=+$/, '').slice(0, -1).toLowerCase();
    return values.flatMap((value) => [
      { what: 'a key or hash as bytes', bytes: value },
      { what: 'a key or hash in hex', text: value.toString('hex') },
      { what: 'a key or hash in hex, byte by byte', text: value.toString('hex').replace(/(..)(?!$)/g, '$1 ') },
      { what: 'a key or hash in base64', text: base64(value, 'base64') },
      { what: 'a key or hash in base64 for addresses', text: base64(value, 'base64url') },
      { what: 'a key or hash as a list of bytes', text: `${value.join(',')},` },
    ]);
  } finally {
    d.close();
  }
}

/**
 * Looks for many byte strings at once (Aho–Corasick): there are thousands of spellings and as many
 * places to look in. The states are numbered rows of one table with the next state for every byte, so
 * a byte of a text takes one step, whatever came before it.
 *
 * With `anyCase` the patterns are in lower case, and an ASCII capital in a text counts as its small letter.
 */
export function finder(patterns: { bytes: Uint8Array; what: string }[], anyCase = false): (haystack: Uint8Array) => Set<string> {
  // Bytes that no pattern has are all the same to the search: they share column 0.
  const column = new Uint16Array(256);
  let columns = 1;
  let most = 1;
  for (const { bytes } of patterns) {
    most += bytes.length;
    for (const byte of bytes) if (column[byte] === 0) column[byte] = columns++;
  }
  if (anyCase) for (let capital = 65; capital <= 90; capital++) column[capital] = column[capital + 32]!;

  // First the tree of the patterns; 0 is the start and, as no pattern leads back to it, "no such state".
  const next = new Int32Array(most * columns);
  const ends: (string[] | undefined)[] = [];
  let states = 1;
  for (const { bytes, what } of patterns) {
    let at = 0;
    for (const byte of bytes) at = next[at * columns + column[byte]!] ||= states++;
    (ends[at] ??= []).push(what);
  }

  // Then, from the short beginnings to the long ones, where each state goes on with a byte that is not
  // in the tree: where the longest end of it that is a state itself goes, which is known by then.
  const shorter = new Int32Array(states);
  const queue = [0];
  for (const state of queue) {
    const back = shorter[state]!;
    if (state !== 0 && ends[back]) ends[state] = [...(ends[state] ?? []), ...ends[back]];
    for (let c = 0; c < columns; c++) {
      const beside = state === 0 ? 0 : next[back * columns + c]!;
      const to = next[state * columns + c]!;
      if (to === 0) next[state * columns + c] = beside;
      else {
        shorter[to] = beside;
        queue.push(to);
      }
    }
  }
  const isEnd = Uint8Array.from({ length: states }, (_, state) => (ends[state] ? 1 : 0));

  return (haystack) => {
    const found = new Set<string>();
    let at = 0;
    for (let i = 0; i < haystack.length; i++) {
      at = next[at * columns + column[haystack[i]!]!]!;
      if (isEnd[at] === 1) for (const what of ends[at]!) found.add(what);
    }
    return found;
  };
}

/** Packed bytes hide every name: a ZIP, known by its first bytes, is looked into file by file. One that can't be read throws. */
function unpacked(bytes: Buffer): Buffer {
  if (!/^PK[\x03\x05]/.test(bytes.toString('latin1', 0, 3))) return bytes;
  return Buffer.from(Object.entries(unzip(bytes)).map(([name, text]) => `${name}\n${text}`).join('\n'));
}

function searcher(needles: Needle[]): (place: string, haystack: string | Buffer) => Leak[] {
  const texts = finder(needles.filter((n) => n.text).map((n) => ({ bytes: Buffer.from(n.text!), what: n.what })), true);
  const raw = finder(needles.filter((n) => n.bytes).map((n) => ({ bytes: n.bytes!, what: n.what })));
  return (place, haystack) => {
    const buffer = Buffer.isBuffer(haystack) ? unpacked(haystack) : Buffer.from(haystack, 'utf8');
    return [...new Set([...texts(buffer), ...raw(buffer)])].map((what) => ({ place, what }));
  };
}

/** Everything written to stdout, stderr and the console from now on; `quiet` keeps it from the real ones. */
export function captureOutput({ quiet = false } = {}): { text(): string; stop(): void } {
  const parts: string[] = [];
  const undo: (() => void)[] = [];
  const wrap = <T extends object>(target: T, name: keyof T, record: (args: unknown[]) => string) => {
    const before = target[name] as unknown as (...args: unknown[]) => unknown;
    target[name] = ((...args: unknown[]) => {
      parts.push(record(args));
      return quiet ? true : before.apply(target, args);
    }) as never;
    undo.push(() => (target[name] = before as never));
  };
  const written = ([chunk]: unknown[]) => (typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'));
  wrap(process.stdout, 'write', written);
  wrap(process.stderr, 'write', written);
  // As the console spells it, and with everything it would shorten: long lists, deep objects, bytes.
  const whole = (value: unknown) => (value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : inspect(value, { depth: Infinity, maxArrayLength: Infinity, maxStringLength: Infinity }));
  for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const) {
    wrap(console, name, (args) => `${format(...args)}\n${args.filter((a) => typeof a !== 'string').map(whole).join('\n')}\n`);
  }
  return { text: () => parts.join(''), stop: () => undo.splice(0).forEach((f) => f()) };
}

/** Which ids can stand for a parameter of a route, by the word before it. */
const TABLE_OF_SEGMENT: Record<string, string> = {
  projects: 'projects',
  // Both sides of a comparison, `/api/changes/:a/:b` (#163): without this every id would be tried for both.
  changes: 'collections',
  runs: 'runs',
  collections: 'collections',
  selections: 'selections',
  analyses: 'analyses',
  digests: 'digests',
  comments: 'comment_sets',
  posts: 'collection_posts',
  trials: 'trials',
  prompts: 'prompts',
  // The post behind a finding, and the comment beside it (#125), by the finding's number.
  findings: 'findings',
};

export function urlsOf(route: string, ids: (table: string) => string[]): string[] {
  const parts = route.split('/');
  let urls = [''];
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]!;
    let choices = [part];
    if (part.startsWith(':')) {
      // The second of a pair is of the same kind as the first.
      const table = TABLE_OF_SEGMENT[parts[i - 1] === ':a' ? parts[i - 2]! : parts[i - 1]!];
      choices = table ? ids(table) : Object.values(TABLE_OF_SEGMENT).flatMap(ids);
    }
    urls = urls.flatMap((url) => choices.map((c) => `${url}/${c}`));
  }
  return urls;
}

/**
 * The answer's text; a stream is read until it has been silent for a moment. Every request has a
 * connection of its own: the server is in this process, so while a test works without a pause neither
 * side closes one that was kept, and the next request could take one that the server is just giving up.
 */
async function bodyOf(url: string, saysNothing: boolean): Promise<{ status: number; body: string }> {
  const stop = new AbortController();
  /** What comes, or null once nothing has come for a moment. */
  const orSilence = async <T>(what: Promise<T>): Promise<T | null> => {
    let timer: NodeJS.Timeout | undefined;
    const silence = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 100)));
    // Stopped below, it fails with nobody waiting any more.
    what.catch(() => {});
    return Promise.race([what, silence]).finally(() => clearTimeout(timer));
  };
  const asked = fetch(url, { signal: stop.signal, headers: { connection: 'close' } });
  const res = saysNothing ? await orSilence(asked) : await asked;
  const chunks: Buffer[] = [];
  if (res) {
    const reader = res.body!.getReader();
    const streams = res.headers.get('content-type')?.startsWith('text/event-stream');
    for (;;) {
      const next = streams ? await orSilence(reader.read()) : await reader.read();
      if (next === null || next.done) break;
      chunks.push(Buffer.from(next.value));
    }
  }
  stop.abort();
  // A download's name is part of what is said.
  const savedAs = res?.headers.get('content-disposition');
  return { status: res?.status ?? 0, body: `${savedAs ? `${savedAs}\n` : ''}${unpacked(Buffer.concat(chunks)).toString('utf8')}` };
}

/** Every GET route of the app, found from the app itself, with every id of the database. */
export async function answersOf(
  app: FastifyInstance,
  database: string,
  /** Only the routes that match; all of them when left out. */
  only = /./,
): Promise<{ answers: Map<string, string>; unreached: string[] }> {
  const { routesOf } = await import('../../src/server/http/app.js');
  const routes = routesOf.get(app)!.filter((r) => r.method === 'GET' && only.test(r.url)).map((r) => r.url);
  if (routes.length === 0) throw new Error('The app names no route.');
  const address = app.server.listening ? `http://127.0.0.1:${(app.server.address() as { port: number }).port}` : await app.listen({ host: '127.0.0.1', port: 0 });
  const d = new DatabaseSync(database, { readOnly: true });
  const known = new Map<string, string[]>();
  const ids = (table: string) => {
    let found = known.get(table);
    // A finding is asked for by its number; the first ones of every analysis are of posts and of comments.
    const sql = table === 'findings' ? 'SELECT DISTINCT number AS id FROM findings WHERE number <= 12' : `SELECT id FROM ${table}`;
    if (!found) known.set(table, (found = d.prepare(sql).all().map((r) => String(r.id))));
    return found;
  };
  // The stream of a run without events: not even its headers come before the first ping, after 15 seconds.
  const quiet = new Set(d.prepare('SELECT id FROM runs WHERE id NOT IN (SELECT run_id FROM run_events)').all().map((r) => `/api/runs/${String(r.id)}/events`));
  const answers = new Map<string, string>();
  const unreached: string[] = [];
  try {
    for (const route of routes) {
      let reached = false;
      for (const path_ of urlsOf(route, ids)) {
        let url: string | null = path_;
        while (url) {
          const { status, body } = await bodyOf(address + url, quiet.has(url));
          answers.set(url, body);
          if (status === 200) reached = true;
          // Pages of a list: follow them to the end.
          const next: unknown = body.startsWith('{') ? (JSON.parse(body) as { next?: unknown }).next : null;
          url = typeof next === 'number' ? `${path_}?before=${next}` : null;
        }
      }
      if (!reached) unreached.push(route);
    }
  } finally {
    d.close();
  }
  return { answers, unreached };
}

export interface Looked {
  /** The accounts the fake showed: `fake.hidden()`. */
  hidden: Identity[];
  /** The folder with the database, its -wal, the backups and the session file. */
  folder: string;
  database: string;
  answers: Map<string, string>;
  /** What was written to stdout, stderr and the console meanwhile. */
  output: string;
  /** Drawn pages, exports, requests to a model and whatever else there is. */
  also?: Record<string, string | Buffer>;
}

/** Building the search takes longer than searching, so it is kept for the same accounts and secrets. */
let built: { key: string; inDatabase: ReturnType<typeof searcher>; everywhere: ReturnType<typeof searcher> } | null = null;

function searchersFor(looked: Looked) {
  const secrets = needlesOfSecrets(looked.database);
  const key = JSON.stringify([looked.hidden.map((w) => w.id), secrets.map((n) => n.text ?? n.bytes!.toString('hex'))]);
  if (built?.key !== key) {
    const people = looked.hidden.flatMap(needlesOf);
    built = { key, inDatabase: searcher(people), everywhere: searcher([...people, ...secrets]) };
  }
  return built;
}

export function leaks(looked: Looked): Leak[] {
  if (looked.hidden.length === 0) throw new Error('The fake had nothing to hide, so this proves nothing.');
  if (looked.answers.size === 0) throw new Error('No answer of the API was looked into, so this proves nothing.');
  const { inDatabase, everywhere } = searchersFor(looked);
  const found: Leak[] = [];

  for (const entry of fs.readdirSync(looked.folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    // The key and the hashes belong into the database, its -wal and its backups.
    const isDatabase = /\.sqlite(-wal|-shm)?$/.test(entry.name);
    found.push(...(isDatabase ? inDatabase : everywhere)(`file ${entry.name}`, fs.readFileSync(file)));
  }
  // Every value by itself too: a long one is split over pages of the file.
  const d = new DatabaseSync(looked.database, { readOnly: true });
  try {
    const tables = d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts'").all();
    for (const { name } of tables) {
      for (const row of d.prepare(`SELECT * FROM ${String(name)}`).all()) {
        for (const value of Object.values(row)) {
          if (value === null) continue;
          found.push(...inDatabase(`table ${String(name)}`, value instanceof Uint8Array ? Buffer.from(value) : String(value)));
        }
      }
    }
  } finally {
    d.close();
  }
  for (const [url, body] of looked.answers) found.push(...everywhere(`GET ${url}`, body));
  found.push(...everywhere('address', [...looked.answers.keys()].join('\n')));
  found.push(...everywhere('console', looked.output));
  for (const [place, what] of Object.entries(looked.also ?? {})) found.push(...everywhere(place, what));
  return found;
}
