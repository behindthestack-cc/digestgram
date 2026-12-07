import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/api.js';
import { appVersion } from '../src/server/version.js';

// A throwaway database and session, so the test never touches the user's data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-api-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

describe('HTTP API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers GET /api/version with the app version', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/version' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ version: appVersion() });
  });

  it('accepts a bodyless POST that declares a JSON content type', async () => {
    // Regression: Fastify's default parser answers 400 "Body cannot be empty" here, which
    // broke "start run", "cancel", "verify models" and "log out" from the UI.
    const res = await app.inject({
      method: 'POST',
      url: '/api/runs/does-not-exist/cancel',
      headers: { 'content-type': 'application/json' },
      payload: '',
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Run not found.' });
  });

  it('still rejects malformed JSON', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/runs/does-not-exist/cancel',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(res.statusCode).toBe(400);
  });

  it('parses a normal JSON body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/setup/telegram/credentials',
      headers: { 'content-type': 'application/json' },
      payload: { apiId: '1234567', apiHash: '51c0ffee51c0ffee51c0ffee51c0ffee' },
    });
    // The body must reach the route's schema: a valid one is accepted, an invalid one is not.
    expect(res.statusCode).toBe(200);
    const bad = await app.inject({
      method: 'POST',
      url: '/api/setup/telegram/credentials',
      headers: { 'content-type': 'application/json' },
      payload: { apiId: 'nope', apiHash: 'short' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatch(/api_id is a number/);
  });

  describe('POST /api/projects/:id/runs window', () => {
    const body = {
      name: 'Window project',
      brief: { description: '', answers: [], keywords: [], topicStatement: 'Central banks', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: null }],
      settings: { depth: 1, lookbackHours: 168, postsPerChannel: 100, maxChannelsTotal: 60, maxSimilarPerChannel: 12, language: 'en' },
    };

    async function projectId() {
      const res = await app.inject({ method: 'POST', url: '/api/projects', headers: { 'content-type': 'application/json' }, payload: body });
      return res.json().project.id as string;
    }
    const start = (id: string, payload?: unknown) =>
      app.inject({ method: 'POST', url: `/api/projects/${id}/runs`, headers: { 'content-type': 'application/json' }, payload: payload as object });

    it.each([0, 2161, 1.5, 'week'])('refuses lookbackHours %s with a 400', async (value) => {
      const res = await start(await projectId(), { lookbackHours: value });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(/window/i);
    });

    it('accepts a valid window and no body, which reach the Telegram check instead', async () => {
      const id = await projectId();
      for (const payload of [{ lookbackHours: 24 }, undefined]) {
        const res = await start(id, payload);
        expect(res.statusCode).toBe(400);
        expect(res.json().error).toMatch(/Telegram is not connected/);
      }
    });
  });
});
