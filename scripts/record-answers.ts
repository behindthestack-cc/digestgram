/**
 * Writes down what the app answers on a database: every route that reads stored data, the
 * replay of every run, and what is answered once digests and then projects were deleted.
 *
 *   npx tsx scripts/record-answers.ts <database file> <output folder> [--without-added-fields] [--parts] [--modules]
 *
 * The given file is never opened. It is copied, with its -wal file, to a throwaway folder, and
 * the app works on the copy. Recording one database before and after a change and comparing
 * the two folders shows whether users see the same.
 *
 * With --parts, the routes of collections, selections, comparisons, deletion lists and what a
 * digest was made from are recorded too (tests/recorded/api-0.5.0/; a database from before them has
 * no such answers to compare).
 *
 * With --modules, what the app says about analyses, comments, scope checks, trials, what is new,
 * saved prompts and exports is recorded too, into `modules/`: every GET route of these, and the
 * POST routes that only calculate (estimates and costs, also those of a refresh, which repeats
 * questions, comments and checks), with fixed requests. Lists of posts are asked for to their last
 * page. No model and no Telegram is asked: the list of models and their prices are invented and
 * every other request out of the machine fails. Left out: GET /api/models and /api/telegram/search
 * (they ask OpenRouter and Telegram), GET /api/status (keys and login of this machine), and every
 * POST that starts a run, asks a model or stores something.
 *
 * With --without-added-fields, the fields listed in tests/helpers/addedFields.ts are left out, as
 * the tests need it to compare with tests/recorded/, which was made before they were added.
 * A request listed there as refused today must be refused, and its answer of then is written.
 *
 * It runs with the code of older and newer versions, whose tables differ, so it knows no table
 * and no SQL: only CONFIG_PATH and the config file, `buildApp`, `getDb` and the replay. With
 * --modules it also takes the names of the models from `getConfig`, and the ids of the trials from
 * the table `trials` where there is one, because no answer of the app names them.
 *
 * To record with the code of an older version, run it in a worktree of that commit: copy this file
 * to its `scripts/` and `tests/helpers/unzip.ts` (and, for --without-added-fields,
 * `tests/helpers/addedFields.ts`) to its `tests/helpers/`, then run it there as above, e.g.
 *
 *   git worktree add /tmp/old <commit> && ln -s "$PWD/node_modules" /tmp/old/node_modules
 *   cp scripts/record-answers.ts /tmp/old/scripts/ && cp tests/helpers/unzip.ts /tmp/old/tests/helpers/
 *   (cd /tmp/old && npx tsx scripts/record-answers.ts <database file> <output folder> --parts --modules)
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { TakingOut } from '../tests/helpers/addedFields.js';
import { unzip } from '../tests/helpers/unzip.js';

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
    const body = type.startsWith('application/json') ? res.json() : type === 'application/zip' ? zipped(res) : res.payload;
    // A page is kept line by line, so that a difference shows where it is.
    this.add(`GET ${url}`, instead({ status: res.statusCode, type, body: typeof body === 'string' ? body.split('\n') : body }));
    return body;
  }

  /** Asks a route that only calculates, and writes down what it was asked with and what it said. */
  async post(url: string, payload: object): Promise<any> {
    const res = await this.app.inject({ method: 'POST', url, payload });
    const body = res.json();
    const key = `POST ${url} ${JSON.stringify(payload)}`;
    // Written down again, an answer would be the `sameAs` of itself, and lost.
    if (!(key in this.answers)) this.add(key, { status: res.statusCode, type: String(res.headers['content-type']), body });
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

/** An export by its files, each with its content, so that a difference shows where it is. */
function zipped(res: { headers: Record<string, unknown>; rawPayload: Buffer }): unknown {
  const files = Object.entries(unzip(res.rawPayload)).sort(([a], [b]) => (a < b ? -1 : 1));
  return { as: res.headers['content-disposition'], files: Object.fromEntries(files.map(([name, text]) => [name, text.split('\n')])) };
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

/** What a list of the app names: a project, a selection, an analysis and so on. */
interface Named {
  id: string;
  [more: string]: any;
}

/** The ids that the lists of a project name, for what is asked about each of them. */
interface Ids {
  projects: Named[];
  collections: Named[];
  selections: (Named & { projectId: string })[];
  analyses: (Named & { projectId: string })[];
  digests: Named[];
  sets: Named[];
  checks: Set<string>;
  refreshes: Set<string>;
  /** The questions of the prompts that the app brings along. */
  supplied: string[];
}

const COMMENT_SHOWS = ['support', 'oppose', 'mixed', 'unrelated', 'unsure', 'hostile', 'without'];
const CHANGE_GROUPS = ['new', 'edited', 'gone', 'same', 'nc-earlier', 'nc-later'];
const KEPT_GROUPS = ['now-new', 'now-edited', 'now-uncomparable', 'now-otherwise', 'lost-gone', 'lost-edited', 'lost-uncomparable', 'lost-otherwise'];

/** What the requests that only calculate are asked with. */
const COMMENT_REQUESTS: object[] = [
  {},
  { choose: 'newest', share: 50, posts: 'most', most: 3, perPost: 5, total: 50 },
  { choose: 'most', questions: [{ kind: 'yesno', words: 'Do they agree?' }] },
];
const NEW_QUESTIONS: object[] = [
  { kind: 'yesno', words: 'Do they agree?' },
  { kind: 'choice', words: 'Which way?', options: ['for', 'against'] },
];
const QUESTION = 'Who speaks of the tide?';
const COLUMNS = [{ name: 'who', type: 'list', values: ['fishers', 'others'] }, { name: 'where', description: 'the place' }];
const CHECK_REQUESTS: object[] = [
  { question: QUESTION },
  { question: QUESTION, columns: COLUMNS, selected: 3, leftOut: 3, words: ['tide'], postQuestion: 'Does it speak of the tide?' },
];

const unique = <T>(items: T[]): T[] => [...new Set(items)];

/** Asks for a list to its last page and returns the first. `nextOf` says from a page how the next one is asked for. */
async function getPages(book: Book, url: string, nextOf: (body: any) => string | false): Promise<any> {
  const first = await book.get(url);
  let next = nextOf(first);
  while (next) next = nextOf(await book.get(`${url}${url.includes('?') ? '&' : '?'}${next}`));
  return first;
}

/** The most posts of one page that the app gives. */
const PAGE = 200;
const afterPosts = (body: any): string | false => {
  const next = (body.page ?? body).next;
  return next ? `after=${next}` : false;
};

/** With the clock at the next midnight (UTC), for answers that say the moment they were asked. */
async function atMidnight(ask: () => Promise<unknown>): Promise<void> {
  const real = Date.now;
  const day = 24 * 60 * 60 * 1000;
  const midnight = Math.ceil(real() / day) * day;
  Date.now = () => midnight;
  try {
    await ask();
  } finally {
    Date.now = real;
  }
}

/** The prompts, settings and what the lists of each project name. */
async function recordLists(book: Book, projects: Named[]): Promise<Ids> {
  const ids: Ids = { projects, collections: [], selections: [], analyses: [], digests: [], sets: [], checks: new Set(), refreshes: new Set(), supplied: [] };
  await book.get('/api/version');
  await book.get('/api/scope-check/settings');
  const { prompts } = await book.get('/api/prompts');
  ids.supplied = prompts.filter((p: Named) => p.kind === 'supplied').map((p: Named) => p.values.question);
  for (const { id } of [...prompts, { id: 'unknown' }]) await book.get(`/api/prompts/${id}`);
  for (const { id: projectId } of [...projects, { id: 'unknown' }]) {
    const { analyses = [] } = await book.get(`/api/projects/${projectId}/analyses`);
    ids.analyses.push(...analyses.map((a: Named) => ({ ...a, projectId })));
    await book.get(`/api/projects/${projectId}/digest-prompt`);
  }
  for (const { id: projectId } of projects) {
    const { collections = [] } = (await book.get(`/api/projects/${projectId}/collections`)) ?? {};
    ids.collections.push(...collections);
    ids.selections.push(...collections.flatMap((c: Named) => c.selections.map((s: Named) => ({ ...s, projectId }))));
    const { digests = [] } = await book.get(`/api/digests?projectId=${projectId}`);
    ids.digests.push(...digests.map((d: Named) => ({ ...d, projectId })));
  }
  const { runs } = await book.get('/api/runs');
  for (const run of runs) if (run.stats?.scopeCheckId) ids.checks.add(run.stats.scopeCheckId);
  return ids;
}

/** Every post of a collection and of each two of its selections, its line, what changed in it, and what a refresh would cost. */
async function recordCollection(book: Book, { id, selections }: Named, ids: Ids): Promise<void> {
  await getPages(book, `/api/collections/${id}/posts?limit=${PAGE}`, afterPosts);
  for (const a of selections) {
    for (const b of selections) if (a.id !== b.id) await getPages(book, `/api/compare/${a.id}/${b.id}/posts?limit=${PAGE}`, afterPosts);
  }
  const withComments = selections.map((s: Named) => s.id);
  for (const body of [{}, { comments: withComments }, { channels: 'same', window: 'since' }]) {
    await atMidnight(() => book.post(`/api/collections/${id}/refresh/preview`, body));
  }
  const { refreshes = [] } = await book.get(`/api/collections/${id}/line`);
  for (const refresh of refreshes) ids.refreshes.add(refresh.id);
  const { collections = [] } = await book.get(`/api/collections/${id}/changes`);
  for (const other of collections) {
    if (other.id !== id) await recordChanges(book, `/api/changes/${other.id}/${id}`);
  }
}

async function recordChanges(book: Book, base: string): Promise<void> {
  const compared = await book.get(base);
  if (!compared.changes) return;
  const reasons = compared.changes.posts.notComparable.map((n: { side: string; reason: string }) => `nc-${n.side}-${n.reason}`);
  for (const group of unique([...CHANGE_GROUPS, ...reasons, 'unknown'])) await getPages(book, `${base}/posts?group=${group}&limit=${PAGE}`, afterPosts);
  for (const first of compared.selections.earlier) {
    for (const second of compared.selections.later) {
      const pair = `first=${first.id}&second=${second.id}`;
      await book.get(`${base}/selections?${pair}`);
      for (const group of KEPT_GROUPS) await getPages(book, `${base}/posts?group=${group}&${pair}&limit=${PAGE}`, afterPosts);
    }
  }
}

/** What the scope check of a question would cost, and the check of it that is there. */
async function recordCheckOf(book: Book, selectionId: string, question: object, ids: Ids): Promise<void> {
  const base = `/api/selections/${selectionId}/scope-checks`;
  // Without a seed the sample is drawn anew each time.
  await book.post(`${base}/estimate`, { seed: 5, ...question });
  const { check } = await book.post(`${base}/find`, question);
  if (check) ids.checks.add(check.id);
}

/** Every analysis: its page, findings, what is new in it, its export, and what asking it again would cost. */
async function recordAnalysis(book: Book, id: string, numbersOf: Map<string, number[]>, ids: Ids): Promise<void> {
  const base = `/api/analyses/${id}`;
  const { analysis } = await book.get(base);
  if (analysis) {
    const asked = { question: analysis.question, columns: analysis.columns };
    await book.post(`/api/selections/${analysis.selectionId}/question-estimate`, asked);
    await recordCheckOf(book, analysis.selectionId, asked, ids);
  }
  const numbers = numbersOf.get(id) ?? [];
  for (const n of [...numbers, 0]) await book.get(`${base}/findings/${n}/post`);
  for (const part of ['/deletion', '/missing-parts', '/rewrite']) await book.get(base + part);
  const { check } = (await book.get(`${base}/scope-check`)) ?? {};
  if (check) ids.checks.add(check.id);
  const { news } = await book.get(`${base}/news`);
  await book.get(`${base}/news/answer`);
  await book.get(`${base}/export`);
  for (const { id: since } of news?.choices ?? []) {
    await book.get(`${base}/news?since=${since}`);
    await book.get(`${base}/news/answer?since=${since}`);
    await book.get(`${base}/export?since=${since}`);
    for (const [of, found] of [['now', numbers], ['before', numbersOf.get(since) ?? []]] as const) {
      for (const n of found) await book.get(`${base}/news/versions?since=${since}&of=${of}&finding=${n}`);
    }
  }
}

/** The requests for the price of a question: plain, with columns, in small parts, by a model without a price, of the app's own prompts, with a set of comments, and of the posts of a result. */
function questionRequests(selection: Ids['selections'][number], ids: Ids, sets: Named[]): object[] {
  const results = ids.analyses.filter((a) => a.projectId === selection.projectId);
  const digests = ids.digests.filter((d) => d.projectId === selection.projectId);
  return [
    {},
    { question: QUESTION, columns: COLUMNS, draw: 7 },
    { question: QUESTION, language: 'de', hideOrigin: true },
    { question: QUESTION, partChars: 300 },
    { question: QUESTION, models: { reader: 'invented/without-a-price' } },
    // The answer to a prompt of the app is in the language of the posts.
    ...ids.supplied.map((question) => ({ question, language: 'auto' })),
    ...sets.flatMap((s) => [
      { question: QUESTION, comments: { set: s.id } },
      { question: QUESTION, comments: { set: s.id, onlyPosts: true } },
    ]),
    ...results.map((a) => ({ question: QUESTION, only: { kind: 'analysis', id: a.id } })),
    ...digests.map((d) => ({ question: QUESTION, only: { kind: 'digest', id: d.id } })),
  ];
}

/** The forms of a question of a selection: plain, from an earlier one, and from the posts of a result. */
function formQueries(selection: Ids['selections'][number], ids: Ids): string[] {
  const results = ids.analyses.filter((a) => a.projectId === selection.projectId);
  const digests = ids.digests.filter((d) => d.projectId === selection.projectId);
  return [
    '',
    '?made=1',
    ...results.flatMap((a) => [`?from=${a.id}`, `?after=analysis:${a.id}`]),
    ...digests.map((d) => `?after=digest:${d.id}`),
  ];
}

async function recordSelection(book: Book, selection: Ids['selections'][number], ids: Ids): Promise<void> {
  const base = `/api/selections/${selection.id}`;
  await getPages(book, `${base}/posts?limit=${PAGE}`, afterPosts);
  await book.get(`${base}/analyses`);
  const { sets = [] } = await book.get(`${base}/comments`);
  ids.sets.push(...sets);
  const { posts = [] } = await book.get(`${base}/comments/posts`);
  for (const part of ['/comments/read', '/digest-prompt', '/made-for', '/scope-check-switch']) await book.get(base + part);
  for (const query of formQueries(selection, ids)) await book.get(`${base}/question-form${query}`);
  const marked = posts.slice(0, 2).map((p: { postId: number }) => p.postId);
  for (const body of [...COMMENT_REQUESTS, ...(marked.length > 0 ? [{ posts: 'marked', marked, perPost: 1 }] : [])]) {
    await book.post(`${base}/comments/estimate`, body);
    await book.post(`${base}/comments/cost`, body);
  }
  for (const body of questionRequests(selection, ids, sets)) await book.post(`${base}/question-estimate`, body);
  const asked = ids.analyses.filter((a) => a.projectId === selection.projectId).map((a) => ({ question: a.question }));
  for (const body of [...CHECK_REQUESTS, ...asked]) await recordCheckOf(book, selection.id, body, ids);
}

async function recordComments(book: Book, id: string): Promise<void> {
  const base = `/api/comments/${id}`;
  const { set } = await book.get(base);
  for (const part of ['/deletion', '/export', '/judgement', '/examples']) await book.get(base + part);
  for (const body of NEW_QUESTIONS) await book.post(`${base}/questions/cost`, body);
  if (!set) return;
  const own = set.questions.flatMap((q: { id: string; values: { key: string }[] }) => [...q.values.map((v) => v.key), 'without'].map((v) => `q:${q.id}:${v}`));
  for (const { postId } of set.posts) {
    await book.get(`${base}/examples?post=${postId}`);
    const ofPost = `${base}/posts/${postId}`;
    const earlier = (body: any) => body.next && `before=${body.next}`;
    const { comments = [] } = await getPages(book, ofPost, earlier);
    // For posts with fewer comments than a page holds.
    if (comments.length > 0) await book.get(`${ofPost}?before=${comments[0].msgId}`);
    for (const show of unique([...COMMENT_SHOWS, ...own])) await getPages(book, `${ofPost}?show=${encodeURIComponent(show)}`, earlier);
  }
}

async function recordCheck(book: Book, id: string, ids: Ids): Promise<void> {
  const base = `/api/scope-checks/${id}`;
  const { check } = await book.get(base);
  for (const part of ['/way-out', '/prefill']) await book.get(base + part);
  for (const filter of ['', 'group=selected', 'group=left_out', 'match=yes', 'match=no', 'match=none', 'match=differ']) {
    let page = 1;
    let shown = 0;
    await getPages(book, `${base}/posts?${filter}`, ({ total = 0, posts = [] }) => {
      shown += posts.length;
      return posts.length > 0 && shown < total && `page=${++page}`;
    });
  }
  if (!check) return;
  // The same question again, and with other search words. Its answers are there already, but only those
  // of the model it was asked with count.
  const again = { question: check.question, columns: check.columns, seed: check.seed, ...(check.ownQuestion ? { postQuestion: check.postQuestion } : {}) };
  const { jev } = (await import('../src/server/config.js')).getConfig();
  const { model } = jev;
  jev.model = check.model;
  try {
    for (const body of [again, { ...again, words: ['tide'] }]) await recordCheckOf(book, check.selectionId, body, ids);
  } finally {
    jev.model = model;
  }
}

/** The findings of each analysis by number, which the other requests about one name. */
async function findingsNumbers(book: Book, ids: Ids): Promise<Map<string, number[]>> {
  const numbers = new Map<string, number[]>();
  for (const { id } of ids.analyses) {
    const { findings = [] } = await book.get(`/api/analyses/${id}/findings`);
    numbers.set(id, findings.map((f: { number: number }) => f.number));
  }
  return numbers;
}

/** The routes of analyses, comments, scope checks, trials, what is new, saved prompts and exports. */
async function recordModules(newBook: (file: string) => Book, out: string, projects: Named[], trialIds: string[]): Promise<void> {
  const write = async (file: string, ask: (book: Book) => Promise<unknown>) => {
    const book = newBook(`modules/${file}`);
    await ask(book);
    book.write(out);
  };
  let ids!: Ids;
  await write('lists.json', async (book) => (ids = await recordLists(book, projects)));
  let numbers!: Map<string, number[]>;
  await write('findings.json', async (book) => (numbers = await findingsNumbers(book, ids)));
  for (const collection of ids.collections) await write(`collections/${fileName(collection.id)}`, (book) => recordCollection(book, collection, ids));
  for (const { id } of [...ids.analyses, { id: 'unknown' }]) {
    await write(`analyses/${fileName(id)}`, (book) => recordAnalysis(book, id, numbers, ids));
  }
  for (const selection of ids.selections) await write(`selections/${fileName(selection.id)}`, (book) => recordSelection(book, selection, ids));
  for (const id of [...ids.sets.map((s) => s.id), 'unknown']) await write(`comments/${fileName(id)}`, (book) => recordComments(book, id));
  for (const { id } of [...ids.digests, { id: 'unknown' }]) {
    await write(`digests/${fileName(id)}`, async (book) => {
      await book.get(`/api/digests/${id}/changes`);
      await book.get(`/api/digests/${id}/export`);
      const { check } = await book.get(`/api/digests/${id}/scope-check`);
      if (check) ids.checks.add(check.id);
    });
  }
  for (const id of [...ids.checks, 'unknown']) await write(`checks/${fileName(id)}`, (book) => recordCheck(book, id, ids));
  for (const id of [...trialIds, 'unknown']) await write(`trials/${fileName(id)}`, (book) => book.get(`/api/trials/${id}`));
  for (const id of [...ids.refreshes, 'unknown']) await write(`refreshes/${fileName(id)}`, (book) => book.get(`/api/refreshes/${id}`));
}

/** The model ids that the config and the stored runs name. */
async function modelsNamed(app: FastifyInstance, config: unknown): Promise<string[]> {
  const names = new Set<string>();
  const look = (value: unknown, key: string): void => {
    if (typeof value === 'string') {
      if (value && /model|^jev$|^planner$|^filter$|^writer$|^reader$|^reconciler$/i.test(key)) names.add(value);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) look(v, key === 'models' ? key + k : k);
    }
  };
  look(config, '');
  const res = await app.inject({ method: 'GET', url: '/api/runs' });
  for (const run of res.json().runs) look(run.stats?.models, 'models');
  return [...names].sort();
}

/**
 * Every request out of the machine fails, except for the list of models: that one is answered with
 * invented prices, so that the costs are calculated and are the same in every recording. Each model
 * has prices of its own, so that a cost reckoned with those of another model shows.
 */
function inventedPrices(models: () => string[]): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!/\/models(\?|$)/.test(url)) throw new Error('record-answers asks no one outside');
    const data = models().map((id) => {
      const [a, b] = createHash('sha256').update(id).digest();
      const pricing = { prompt: ((100 + a!) / 1e8).toFixed(8), completion: ((400 + b!) / 1e8).toFixed(8) };
      return { id, name: id, context_length: 128_000, top_provider: { max_completion_tokens: 32_000 }, pricing };
    });
    return new Response(JSON.stringify({ data }), { headers: { 'content-type': 'application/json' } });
  };
  return () => {
    globalThis.fetch = real;
  };
}

async function recordAll(
  app: FastifyInstance,
  replay: Replay,
  out: string,
  added?: TakingOut,
  parts = false,
  modules?: { trialIds: string[] },
): Promise<void> {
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
  if (modules) {
    // A key, so that the app says the price of a request and not that it has none. It is never sent.
    process.env.OPENROUTER_API_KEY = 'record-answers-invented-key';
    await recordModules(newBook, out, listed, modules.trialIds);
    delete process.env.OPENROUTER_API_KEY;
  }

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
export async function record(databaseFile: string, out: string, added?: TakingOut, parts = false, modules = false): Promise<void> {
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

    let models: string[] = [];
    const restoreFetch = modules ? inventedPrices(() => models) : undefined;

    const { getDb } = await import('../src/server/db.js');
    const { buildApp } = await import('../src/server/api.js');
    const { replayWriterInput } = await import('../src/server/pipeline/replay.js');
    getDb(); // opens the copy and brings it up to date
    const app = buildApp();
    let trialIds: string[] = [];
    if (modules) {
      const { getConfig } = await import('../src/server/config.js');
      models = await modelsNamed(app, getConfig());
      const table = getDb().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'trials'").get();
      if (table) trialIds = (getDb().prepare('SELECT id FROM trials ORDER BY id').all() as { id: string }[]).map((t) => t.id);
    }
    // Up to 0.10.0 the app answers some odd limits with 500 and logs it. The answer is recorded, so the log is noise.
    const logError = console.error;
    console.error = (...args: unknown[]) => void (args[0] === '[api]' || logError(...args));
    try {
      await recordAll(app, replayWriterInput, out, added, parts, modules ? { trialIds } : undefined);
    } finally {
      restoreFetch?.();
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
  if (!databaseFile || !out || flags.some((f) => !['--without-added-fields', '--parts', '--modules'].includes(f))) {
    console.error('Usage: npx tsx scripts/record-answers.ts <database file> <output folder> [--without-added-fields] [--parts] [--modules]');
    process.exit(1);
  }
  const added = flags.includes('--without-added-fields')
    ? import('../tests/helpers/addedFields.js').then((list) => list.takingOut(flags.includes('--parts') ? list.ADDED_FIELDS_050 : list.ADDED_FIELDS, list.REFUSED))
    : Promise.resolve(undefined);
  added.then((takeOut) => record(databaseFile, out, takeOut, flags.includes('--parts'), flags.includes('--modules'))).then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
