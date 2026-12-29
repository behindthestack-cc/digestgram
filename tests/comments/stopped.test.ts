import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommentPostView } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import { leaks } from '../helpers/privacyOracle.js';
import { freePort, nodeArgs, stopProcess } from '../helpers/serverProcess.js';
import { appOf } from '../helpers/appOf.js';

/** A server that is stopped in the middle of a fetch: what was read stays, and the set says so (#119). */

let t: Awaited<ReturnType<typeof commentsApp>>;
let port: number;
const children: ChildProcess[] = [];
/** Outside the folder of the app, which the oracle for privacy looks into. */
const hiddenFile = path.join(os.tmpdir(), `digestgram-hidden-${process.pid}.json`);
let selectionId: string;

beforeAll(async () => {
  port = await freePort();
  t = await commentsApp(async () => appOf(), { server: { port } });
  ({ selectionId } = await seedSelection(t.fake, [
    { username: 'harbour', tgId: '100', posts: [{ msgId: 1, comments: 250 }, { msgId: 2, comments: 3 }] },
  ]));
  // Only the server may have the database open, or a start can't know that the run is nobody's.
  (await import('../../src/server/db.js')).getDb().close();
});
afterAll(async () => {
  await Promise.all(children.map((child) => stopProcess(child)));
  await t.close();
  fs.rmSync(hiddenFile, { force: true });
});

async function server(stopIn?: string) {
  const config = process.env.CONFIG_PATH!;
  const child = spawn(process.execPath, nodeArgs('src/server/main.ts', ['preloadFakeComments.ts']), {
    cwd: path.dirname(config),
    env: { PATH: process.env.PATH, HOME: t.tmp, CONFIG_PATH: config, HIDDEN_FILE: hiddenFile, ...(stopIn ? { STOP_IN: stopIn } : {}) },
  });
  children.push(child);
  let out = '';
  const seen = (words: string) =>
    new Promise<void>((resolve, reject) => {
      const look = () => out.includes(words) && resolve();
      child.stdout.on('data', look);
      child.on('exit', () => reject(new Error(`the server ended: ${out}`)));
      look();
    });
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (out += chunk));
  await seen('config   :');
  return { child, seen, written: () => out };
}
const call = async (url: string, body?: object) =>
  (await fetch(`http://127.0.0.1:${port}${url}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})).json();

describe('a server stopped during a fetch', () => {
  it('leaves what it read and nobody’s name, and the next start marks the run', { timeout: 60_000 }, async () => {
    const first = await server('comments');
    const started = (await call(`/api/selections/${selectionId}/comments`, { perPost: 250 })) as { runId: string; commentSetId: string };
    await first.seen('STOPPED_THERE');
    await stopProcess(first.child);

    const second = await server();
    const { run } = (await call(`/api/runs/${started.runId}`)) as { run: { status: string; error: string } };
    expect(run).toMatchObject({ status: 'failed', error: 'The server stopped during this run.' });
    const { set } = (await call(`/api/comments/${started.commentSetId}`)) as { set: { status: string; posts: CommentPostView[] } };
    expect(set.status).toBe('incomplete');
    expect(set.posts.map((p) => [p.state, p.why, p.read])).toEqual([['partly', 'stopped', 100], ['not_reached', null, 0]]);
    await stopProcess(second.child);

    expect(
      leaks({
        hidden: JSON.parse(fs.readFileSync(hiddenFile, 'utf8')),
        folder: t.tmp,
        database: path.join(t.tmp, 'db.sqlite'),
        answers: new Map([['run', JSON.stringify(run)], ['set', JSON.stringify(set)]]),
        output: first.written() + second.written(),
      }),
    ).toEqual([]);
  });
});
