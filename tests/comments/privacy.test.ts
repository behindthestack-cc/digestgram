import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommentSets } from '../../src/client/comments/CommentSetsCard.js';
import { Comments } from '../../src/client/comments/CommentList.js';
import { MarkPosts } from '../../src/client/comments/MarkPosts.js';
import { DeletionDialogBody } from '../../src/client/deletion/DeletionDialogBody.js';
import { CommentSetPage } from '../../src/client/pages/Comments.js';
import { CommentsRun } from '../../src/client/runs/CommentsRun.js';
import { ExampleGroups } from '../../src/client/comments/Examples.js';
import { NO_FIND, READY } from '../../src/shared/commentFind.js';
import { SHOWN_BY, type CommentExamples, type CommentPage, type CommentPostView } from '../../src/shared/comments.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { makeZip } from '../../src/server/export/zip.js';
import { ROLES } from '../helpers/fake-comments-telegram.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import type { SetQuestion } from '../../src/shared/commentQuestions.js';
import { answersOf, captureOutput, leaks, type Looked } from '../helpers/privacyOracle.js';
import { wholeApp } from '../helpers/wholeApp.js';

/** After a fetch and a judgement, nobody's name, username or account number is anywhere (#119, #121). */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
let output: ReturnType<typeof captureOutput>;
let looked: Looked;
let unreached: string[];
let database: string;
let otherSelection: string;

beforeAll(async () => {
  output = captureOutput();
  t = await commentsApp(wholeApp);
  gateway.install();
  // Some requests fail and some answers are refused, so that those paths are looked into too.
  gateway.fail = (n) => (n % 5 === 2 ? 400 : null);
  // Every third comment takes a side and is hostile, so that there are examples to look into (#123).
  gateway.answer = (answers) =>
    Object.fromEntries(
      Object.entries(answers).map(([name, a], i) => [
        name,
        i % 3 ? a : name.startsWith('hostile') ? { type: 'noul', noul: 0.9 } : { type: 'choice', choice: 'support', confidence: 0.9, probabilities: { support: 0.9 } },
      ]),
    );
  database = path.join(t.tmp, 'db.sqlite');
  const { selectionId, collectionId } = await seedSelection(t.fake, [
    {
      username: 'harbour',
      tgId: '100',
      posts: [
        { msgId: 1, comments: 400, thread: { size: 400 } },
        { msgId: 2, comments: 120, thread: { size: 120, group: 'second', pageSize: () => 33 } },
        { msgId: 3, comments: 5, thread: { size: 5, error: 'MSG_ID_INVALID' } },
        { msgId: 4, comments: 5, thread: { size: 5, error: 'SOMETHING_NEW' } },
        { msgId: 5, comments: 4, thread: { comments: [{}, { holds: 'service' }, { holds: 'empty' }, {}] } },
      ],
    },
    { username: 'taken', tgId: '101', posts: [{ msgId: 1, comments: 3 }] },
    { username: 'freed', tgId: '102', posts: [{ msgId: 1, comments: 2 }] },
  ]);
  // Two public names that no channel holds any more: one is a person's now, one nobody's.
  t.fake.giveToPerson('taken');
  t.fake.freeName('freed');
  // With questions of the user of both kinds (#122), and one added later with its cost first.
  const questions = [{ kind: 'yesno', words: 'calls for violence', options: [] }];
  const first = await t.fetchComments(selectionId, { perPost: 500, questions });
  // Every way of choosing (#120), few of many, so that answered comments are kept beside the chosen
  // ones: with a post that is asked for its number, one whose jumps are cut short and a share.
  const others = await seedSelection(t.fake, [
    {
      username: 'lighthouse',
      tgId: '103',
      posts: [
        { msgId: 1, reactionsKnown: false, thread: { size: 260 } },
        { msgId: 2, comments: 320, thread: { size: 320, jumpShortfall: 30 } },
      ],
    },
  ]);
  for (const choice of [{ choose: 'spread' }, { choose: 'newest', perPost: 30 }, { choose: 'most', perPost: 30 }, { share: 5 }]) {
    await t.json('POST', `/api/selections/${others.selectionId}/comments/estimate`, choice);
    await t.json('POST', `/api/selections/${others.selectionId}/comments/cost`, choice);
    await t.fetchComments(others.selectionId, { ...choice, questions });
  }
  otherSelection = others.selectionId;
  // Asked again about those without an answer, with the cost first.
  gateway.fail = null;
  await t.json('POST', `/api/selections/${selectionId}/comments/cost`, {});
  await t.json('GET', `/api/comments/${first.setId}/judgement`);
  await t.ended((await t.json('POST', `/api/comments/${first.setId}/judgement`)).body.runId);
  const added = { kind: 'choice', words: 'Who is blamed?', options: ['city', 'port'] };
  await t.json('POST', `/api/comments/${first.setId}/questions/cost`, added);
  await t.ended((await t.json('POST', `/api/comments/${first.setId}/questions`, added)).body.runId);
  // Refused ones too.
  await t.json('POST', `/api/comments/${first.setId}/questions`, added);
  // And one that ends as failed, with an error whose words name somebody.
  t.fake.failRequest(t.fake.requests().length + 3, 'CONNECTION');
  await t.fetchComments(selectionId, { perPost: 500 });
  // And one whose channel can't be found, for an error of the library while the channel is looked up.
  t.fake.failRequest(t.fake.requests().length + 1, 'SOMETHING_ELSE');
  const { setId } = await t.fetchComments(selectionId);
  // And one that is deleted again.
  const { body } = await t.json('GET', `/api/comments/${setId}/deletion`);
  await t.json('DELETE', `/api/comments/${setId}`, { token: body.token });

  // Two collections of a line, so that what says how their comments compare can be asked (#163).
  const { setRefreshOf } = await import('../../src/server/db/refreshLine.js');
  setRefreshOf('collection', others.collectionId, { id: collectionId, name: null, createdAt: new Date().toISOString() });
  const found = await answersOf(t.app, database);
  // It takes the two selections in its query, which the routes don't name.
  const compared = `/api/changes/${collectionId}/${others.collectionId}/selections?first=${selectionId}&second=${others.selectionId}`;
  const answer = await t.json('GET', compared);
  if (answer.status !== 200) throw new Error(JSON.stringify(answer.body));
  found.answers.set(compared, JSON.stringify(answer.body));
  unreached = found.unreached.filter((route) => route !== '/api/changes/:a/:b/selections');
  looked = { hidden: t.fake.hidden(), folder: t.tmp, database, answers: found.answers, output: output.text(), also: await drawnPages() };
  looked.also!['answers to every method'] = t.said.join('\n');
  looked.also!['requests to the gateway'] = gateway.asked.map((r) => `${r.url}\n${r.body}`).join('\n');
  looked.also!['answers of the gateway'] = gateway.answered.join('\n');
}, 120_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  output.stop();
  await t.close();
});

// Checks that wait for nothing are one long piece of work to the event loop, in which the server here
// and vitest's own messages wait: they get their turn after each.
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));

/** The pages of the comments, drawn from what the API answered: what a browser would show. */
async function drawnPages(): Promise<Record<string, string>> {
  const db = await import('../../src/server/db.js');
  const get = async (url: string) => (await t.json('GET', url)).body;
  const pages: Record<string, string> = {};
  const [selection] = (await get('/api/runs')).runs.filter((r: { kind: string }) => r.kind === 'comments');
  const selectionId = (await get(`/api/runs/${selection.id}`)).run.selectionId;
  const { sets } = await get(`/api/selections/${selectionId}/comments`);
  const draw = (name: string, element: React.ReactElement) => (pages[name] = renderToStaticMarkup(element));
  draw('page of the sets', createElement(CommentSets, { sets }));
  const others = (await get(`/api/selections/${otherSelection}/comments`)).sets;
  draw('page of the other sets', createElement(CommentSets, { sets: others }));
  const { posts } = await get(`/api/selections/${selectionId}/comments/posts`);
  draw('page of the marks', createElement(MarkPosts, { posts, marked: new Set<number>(), onChange: () => {} }));
  for (const { id: runId } of (await get('/api/runs')).runs) {
    const { run } = await get(`/api/runs/${runId}`);
    draw(`page of ${runId}`, createElement(CommentsRun, { run, events: db.listEvents(runId), cancelling: false, onCancel: () => {} }));
  }
  for (const { id } of [...sets, ...others]) {
    const { set } = await get(`/api/comments/${id}`);
    draw(`page of ${id}`, createElement(CommentSetPage, { set }));
    for (const post of set.posts) {
      for (let before: number | null = null, n = 0; n === 0 || before !== null; n++) {
        const page: CommentPage = await get(`/api/comments/${id}/posts/${post.postId}${before === null ? '' : `?before=${before}`}`);
        // The lists behind the numbers are the same comments again: one post's are enough.
        const own = set.questions.flatMap((q: SetQuestion) => [...q.values.map((v) => v.key), 'without'].map((key) => `q:${q.id}:${key}`));
        if (n === 0 && post === set.posts[0]) for (const show of [...SHOWN_BY, ...own]) await get(`/api/comments/${id}/posts/${post.postId}?show=${show}`);
        draw(`comments ${id} ${post.postId} ${n}`, createElement(Comments, { postId: post.postId, comments: page.comments, questions: set.questions }));
        before = page.next;
      }
    }
    // Finding posts by their reaction (#123): the filtered pages, the examples of the set and of each post.
    for (const ready of READY) draw(`${ready} of ${id}`, createElement(CommentSetPage, { set, find: { ...NO_FIND, ready, showLeft: true } }));
    for (const post of [null, ...set.posts.map((p: CommentPostView) => p.postId)]) {
      const examples: CommentExamples = await get(`/api/comments/${id}/examples${post === null ? '' : `?post=${post}`}`);
      draw(`examples ${id} ${post ?? 'all'}`, createElement(ExampleGroups, examples));
    }
    draw(`deletion of ${id}`, createElement(DeletionDialogBody, { deletion: await get(`/api/comments/${id}/deletion`) }));
  }
  await get(`/api/selections/${selectionId}/comments/read`);
  await get(`/api/selections/${otherSelection}/comments/read`);
  return pages;
}

describe('after a fetch of comments', { timeout: 60_000 }, () => {
  it('has had something to hide, of every kind and place', () => {
    expect(new Set(looked.hidden.flatMap((w) => [...w.roles]))).toEqual(new Set(ROLES));
    expect(new Set(looked.hidden.map((w) => w.kind))).toEqual(new Set(['person', 'deleted', 'bot', 'channel', 'group']));
  });

  it('has looked into the answers of the comments, the runs and their events', () => {
    const urls = [...looked.answers.keys()].join('\n');
    expect(urls).toMatch(/\/api\/comments\/cms_\w+\n/);
    expect(urls).toMatch(/\/api\/comments\/cms_\w+\/posts\/\d+\?before=/);
    expect(urls).toMatch(/\/api\/runs\/run_\w+\/events/);
    expect([...looked.answers].filter(([url]) => url.endsWith('/events')).some(([, body]) => body.includes('comments read'))).toBe(true);
    expect(unreached.filter((route) => /comment|selections|runs|projects|collections/.test(route))).toEqual([]);
    expect(urls).toMatch(/\/api\/comments\/cms_\w+\/examples\n/);
    expect(urls).toMatch(/\/api\/selections\/sel_\w+\/comments\/read\n/);
    expect(Object.entries(looked.also!).some(([name, html]) => name.startsWith('examples') && String(html).includes('on Telegram'))).toBe(true);
  });

  it('has drawn the pages, with comments on them', () => {
    expect(Object.values(looked.also!).join('')).toContain('Commenter 1');
    expect(Object.keys(looked.also!).some((name) => name.startsWith('deletion of'))).toBe(true);
  });

  it('has kept answered comments for context and drawn their words', async () => {
    const d = new DatabaseSync(database, { readOnly: true });
    const { n } = d.prepare('SELECT count(*) AS n FROM comments WHERE context = 1').get() as { n: number };
    d.close();
    expect(n).toBeGreaterThan(0);
    expect(Object.values(looked.also!).join('')).toContain('(not chosen)');
  });

  it('has asked Jev, and has looked into what was sent and answered', () => {
    expect(gateway.asked.length).toBeGreaterThan(5);
    expect(looked.also!['requests to the gateway']).toContain('stance_c0');
    expect(looked.also!['requests to the gateway']).toContain('own1_c0');
    // Also with comments that were kept only because a chosen one answers them.
    expect(gateway.asked.some((r) => r.state.post.includes('lighthouse') && r.state.context?.length)).toBe(true);
  });

  it('holds no name, username or number of anybody, and no key or hash outside the database', () => {
    expect(leaks(looked)).toEqual([]);
  });
});

// Its checks search everything, some several times: longer than a test's usual limit on a busy machine.
describe('the oracle for privacy', { timeout: 60_000 }, () => {
  const who = () => looked.hidden.find((w) => w.kind === 'person' && w.roles.has('sender'))!;
  const places = () => new Set(leaks(looked).map((l) => l.place));

  it('refuses to say anything when there was nothing to hide or nothing to look into', () => {
    expect(() => leaks({ ...looked, hidden: [] })).toThrow('nothing to hide');
    expect(() => leaks({ ...looked, answers: new Map() })).toThrow('looked into');
  });

  it.each([
    ['name', () => who().name],
    ['username', () => who().username],
    ['phone', () => who().phone],
    ['number', () => who().id],
    ['marked number', () => String(10n ** 12n + BigInt(who().id))],
    ['hex number', () => BigInt(who().id).toString(16).toUpperCase()],
  ])('finds a planted %s', (_what, value) => {
    expect(leaks({ ...looked, also: { page: `<p>${value()}</p>` } }).map((l) => l.place)).toContain('page');
  });

  it('finds a number that the database stores as an integer, and a plain hash of one', async () => {
    const { createHash } = await import('node:crypto');
    const planted = (sql: string, ...values: (string | number | Buffer)[]) => {
      const file = path.join(t.tmp, 'planted', 'planted.sqlite');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.rmSync(file, { force: true });
      const d = new DatabaseSync(file);
      d.exec('CREATE TABLE x (v)');
      d.prepare(sql).run(...values);
      d.close();
      const found = places();
      fs.rmSync(path.dirname(file), { recursive: true });
      return found;
    };
    for (const n of [Number(who().id), -(10 ** 12) - Number(who().id)]) {
      expect(planted('INSERT INTO x VALUES (?)', n)).toContain('file planted.sqlite');
    }
    expect(planted('INSERT INTO x (rowid) VALUES (?)', Number(who().id))).toContain('file planted.sqlite');
    expect(planted('INSERT INTO x VALUES (?)', createHash('sha256').update(who().username).digest('hex').slice(0, 16))).toContain('file planted.sqlite');
    expect(planted('INSERT INTO x VALUES (?)', createHash('sha256').update(`user:${who().id}`).digest())).toContain('file planted.sqlite');
  });

  it('finds what is in the database, its -wal and a backup', () => {
    const d = new DatabaseSync(database);
    d.exec('CREATE TABLE planted (v TEXT)');
    d.prepare('INSERT INTO planted VALUES (?)').run(who().name);
    expect([...places()]).toEqual(expect.arrayContaining(['file db.sqlite-wal', 'table planted']));
    d.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    expect(places()).toContain('file db.sqlite');
    d.exec('DROP TABLE planted');
    d.exec('VACUUM');
    d.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    d.close();
    const backup = path.join(t.tmp, 'db.v3-20260101T000000Z.backup.sqlite');
    fs.writeFileSync(backup, who().username);
    expect(places()).toContain(`file ${path.basename(backup)}`);
    fs.rmSync(backup);
    expect(leaks(looked)).toEqual([]);
  });

  it('finds what is in the session file', () => {
    const session = path.join(t.tmp, 'telegram.session');
    const before = fs.readFileSync(session);
    fs.appendFileSync(session, who().name);
    expect(places()).toContain('file telegram.session');
    fs.writeFileSync(session, before);
  });

  it('looks into a ZIP wherever it is, at its files and their names, and fails where it can’t be read', async () => {
    const zipOf = (name: string, text: string) => makeZip([{ name: 'note.md', data: Buffer.from('Nothing.') }, { name, data: Buffer.from(text) }], new Date('2026-01-01T00:00:00Z'));
    const packed = await zipOf('findings.csv', `by ${who().name}`);
    expect(leaks({ ...looked, also: { export: packed } }).map((l) => l.place)).toContain('export');
    expect(leaks({ ...looked, also: { export: await zipOf(`${who().username}.csv`, 'by nobody') } }).map((l) => l.place)).toContain('export');
    const file = path.join(t.tmp, 'export.zip');
    fs.writeFileSync(file, packed);
    expect(places()).toContain('file export.zip');
    fs.rmSync(file);
    expect(() => leaks({ ...looked, also: { export: packed.subarray(0, 60) } })).toThrow('unzip');
  });

  it.each(['log', 'error', 'stdout', 'stderr'] as const)('finds what is written to %s', (where) => {
    const caught = captureOutput();
    if (where === 'stdout') process.stdout.write(`${who().name}\n`);
    else if (where === 'stderr') process.stderr.write(`${who().name}\n`);
    else console[where](new Error(who().name));
    caught.stop();
    expect(leaks({ ...looked, output: caught.text() }).map((l) => l.place)).toContain('console');
  });

  it('finds a name in what is no text: bytes, and an object that the console would shorten', () => {
    const caught = captureOutput({ quiet: true });
    const deep = { a: { b: { c: { d: [who().name] } } } };
    for (const say of [() => process.stdout.write(Buffer.from(who().name)), () => console.log(Buffer.from(who().name)), () => console.warn(deep), () => console.error(new Error('x', { cause: new Error(who().name) }))]) {
      const before = caught.text().length;
      say();
      expect(leaks({ ...looked, output: caught.text().slice(before) }).map((l) => l.place), String(say)).toContain('console');
    }
    caught.stop();
  });

  it('finds what a route answers and what the stream of the events sends', async () => {
    const db = await import('../../src/server/db.js');
    const { run } = (await t.json('GET', `/api/runs/${(await t.json('GET', '/api/runs')).body.runs[0].id}`)).body;
    db.appendEvent(run.id, { type: 'log', level: 'info', message: who().name });
    let connections = 0;
    t.app.server.on('connection', () => connections++);
    const { answers } = await answersOf(t.app, database, /^\/api\/runs/);
    // None was asked for on a connection that was kept: the server closes one after a while without requests.
    expect(connections).toBe(answers.size);
    const found = leaks({ ...looked, answers }).map((l) => l.place);
    expect(found).toContain(`GET /api/runs/${run.id}/events`);
  });

  it('finds a key or a hash in an answer', () => {
    const d = new DatabaseSync(database, { readOnly: true });
    const { key } = d.prepare('SELECT key FROM collection_keys LIMIT 1').get() as { key: Uint8Array };
    const { hash } = d.prepare('SELECT hash FROM commenters LIMIT 1').get() as { hash: Uint8Array };
    d.close();
    for (const value of [Buffer.from(key).toString('hex'), Buffer.from(hash).toString('hex').slice(0, 16), Buffer.from(hash).toString('base64'), JSON.stringify(Buffer.from(hash))]) {
      expect(leaks({ ...looked, answers: new Map([['/x', value]]) }).map((l) => l.place)).toContain('GET /x');
    }
  });
});
