/**
 * The app with the fake Telegram of the comments, on a database of its own, for the tests of the
 * comments. A test file calls `commentsApp(build)` once, before anything imports the server.
 * `build` imports the routes the test asks and returns `appOf` of them (appOf.ts). `ended` asks those
 * of runs and `fetchComments` those of comments, so a test names these too.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createFakeTelegram, type FakeTelegram } from './fake-comments-telegram.js';
import { logInToFake } from './fakeLogin.js';

export async function commentsApp(build: () => Promise<FastifyInstance>, config: Record<string, object> = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-comments-'));
  process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
  // No key, so nothing is judged, unless a test brings a fake gateway and its key afterwards.
  delete process.env.OPENROUTER_API_KEY;
  fs.writeFileSync(
    process.env.CONFIG_PATH,
    JSON.stringify({
      storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath: path.join(tmp, 'telegram.session') },
      telegram: { maxRequestsPerSecond: 100000 },
      // A question would start a scope check beside itself (#148), which would keep its selection in use.
      scopeCheck: { automatic: false },
      ...config,
    }),
  );
  const fake: FakeTelegram = createFakeTelegram();
  const uninstall = fake.install();
  await logInToFake();
  const app = await build();

  /** Every answer the app gave to `json`, whatever the method. */
  const said: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = async <T = any>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object): Promise<{ status: number; body: T }> => {
    const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
    said.push(res.body);
    return { status: res.statusCode, body: res.json() as T };
  };

  /** Waits until the run has ended, and returns it. */
  const ended = async (runId: string) => {
    for (let i = 0; i < 2000; i++) {
      const { body } = await json('GET', `/api/runs/${runId}`);
      if (body.run.status !== 'running') return body.run;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('the run did not end');
  };

  /** Starts a fetch, waits for its end, and returns the set's view. */
  const fetchComments = async (selectionId: string, choice: object = {}) => {
    const started = await json('POST', `/api/selections/${selectionId}/comments`, choice);
    if (started.status !== 202) throw new Error(`not started: ${JSON.stringify(started.body)}`);
    const run = await ended(started.body.runId);
    const { body } = await json('GET', `/api/comments/${started.body.commentSetId}`);
    return { run, setId: started.body.commentSetId as string, set: body.set };
  };

  return {
    tmp,
    app,
    fake,
    said,
    json,
    ended,
    fetchComments,
    close: async () => {
      uninstall();
      await app.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}
