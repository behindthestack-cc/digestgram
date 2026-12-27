/**
 * What every answer of the API needs, whatever its route: nothing kept by the browser, a body that
 * may be empty, a limit for a body, and errors as JSON. One table, for any app that is built.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/server/api.js';
import { appWith } from '../src/server/http/app.js';
import { appOf } from './helpers/appOf.js';

// A throwaway database and session, so the test never touches the user's data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-answers-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

interface Answer {
  status: number;
  body: unknown;
}

/** The routes of the app under test that the table asks, with what they answer. */
interface Addresses {
  succeeds: Answer & { url: string };
  /** With an error the route gives itself. */
  fails: Answer & { url: string };
}

interface Case extends Partial<Answer> {
  name: string;
  /** An address of the app under test, or one of the routes the test adds to it. */
  ask: keyof Addresses | `/${string}`;
  /** Sent as JSON by a POST; a case without one is a GET. */
  send?: string;
  /** What the terminal is told, which is nothing unless the server failed. */
  logged?: string;
}

/** Two MiB, the most a body may be. A text in quotes is JSON, so this is one of exactly that size. */
const LIMIT = 2 * 1024 * 1024;
const text = (bytes: number) => `"${'a'.repeat(bytes - 2)}"`;

const CASES: Case[] = [
  { name: 'an answer that succeeds', ask: 'succeeds' },
  { name: 'an error that a route gives itself', ask: 'fails' },
  { name: 'an empty body is an empty object', ask: '/api/test/body', send: '', status: 200, body: { got: {} } },
  { name: 'a body of blank space is an empty object', ask: '/api/test/body', send: ' \n ', status: 200, body: { got: {} } },
  { name: 'malformed JSON', ask: '/api/test/body', send: '{not json', status: 400, body: { error: 'Body is not valid JSON.' } },
  { name: 'a body of 2 MB reaches the route', ask: '/api/test/body', send: text(LIMIT), status: 200, body: { got: 'a'.repeat(LIMIT - 2) } },
  { name: 'a body over 2 MB', ask: '/api/test/body', send: text(LIMIT + 1), status: 413, body: { error: 'Request body is too large' } },
  { name: 'an error with a status of its own', ask: '/api/test/throws?status=418', status: 418, body: { error: 'It broke.' } },
  { name: 'an error without a status', ask: '/api/test/throws', status: 500, body: { error: 'It broke.' }, logged: '[api] Error: It broke.' },
  { name: 'an error with a status that is no error', ask: '/api/test/throws?status=302', status: 500, body: { error: 'It broke.' }, logged: '[api] Error: It broke.' },
  { name: 'something thrown that is no Error', ask: '/api/test/throws-text', status: 500, body: { error: 'It broke.' }, logged: '[api] It broke.' },
];

function everyAnswer(of: string, build: () => FastifyInstance, addresses: Addresses) {
  describe(`every answer of ${of}`, () => {
    let app: FastifyInstance;

    beforeAll(async () => {
      app = build();
      app.post('/api/test/body', async (req) => ({ got: req.body }));
      app.get('/api/test/throws', async (req) => {
        const { status } = req.query as { status?: string };
        throw Object.assign(new Error('It broke.'), status && { statusCode: Number(status) });
      });
      app.get('/api/test/throws-text', async () => {
        throw 'It broke.';
      });
      await app.ready();
    });

    afterAll(async () => {
      await app.close();
    });

    it.each(CASES)('$name', async ({ ask, send, status, body, logged = '' }) => {
      const expected = ask === 'succeeds' || ask === 'fails' ? addresses[ask] : { url: ask, status, body };
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await app.inject(
        send === undefined
          ? { method: 'GET', url: expected.url }
          : { method: 'POST', url: expected.url, headers: { 'content-type': 'application/json' }, payload: send },
      );
      const told = log.mock.calls.flat().join(' ');
      log.mockRestore();
      expect(res.statusCode).toBe(expected.status);
      expect(res.json()).toEqual(expected.body);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(told).toBe(logged);
    });
  });
}

const OF_THE_RUNS: Addresses = {
  succeeds: { url: '/api/runs', status: 200, body: { runs: [] } },
  fails: { url: '/api/runs/does-not-exist', status: 404, body: { error: 'Run not found.' } },
};

everyAnswer('the whole app', buildApp, OF_THE_RUNS);

const { registerRuns } = await import('../src/server/api/runs.js');
const { registerNames } = await import('../src/server/api/names.js');
everyAnswer('an app of a few routes', () => appWith(registerRuns, registerNames), OF_THE_RUNS);

it('a test’s app answers 501 for an address it lacks, so no expected 404 passes by mistake', async () => {
  const app = appOf(registerNames);
  const res = await app.inject({ method: 'GET', url: '/api/runs' });
  expect(res.statusCode).toBe(501);
  expect(res.json()).toEqual({ error: 'This app has no such route: GET /api/runs' });
  await app.close();
});
