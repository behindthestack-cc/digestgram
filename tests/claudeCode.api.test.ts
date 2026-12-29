import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { appOf } from './helpers/appOf.js';
import { claudeStandIn, type Scenario } from './helpers/claudeStandIn.js';

/** What Setup says of the Claude subscription (#175), with a stand-in in place of `claude`. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-claude-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const { registerSetup } = await import('../src/server/api/setup.js');

const claude = claudeStandIn();
let app: FastifyInstance;
beforeAll(async () => {
  app = appOf(registerSetup);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  claude.remove();
});
beforeEach(() => claude.play({}));

const look = async () => (await app.inject({ method: 'GET', url: '/api/setup/claude-code' })).json();
const test = async () => (await app.inject({ method: 'POST', url: '/api/setup/claude-code/test' })).json();

const SECRET = 'sk-ant-oat01-made-up-secret';

describe('the state of Claude Code', () => {
  it('says that a login is there but untested, and names the plan, without asking a model', async () => {
    expect(await look()).toEqual({ state: 'untested', plan: 'pro' });
    expect(claude.asked()).toEqual([]);
  });

  it.each<[string, Scenario, object]>([
    ['an answer', {}, { state: 'working', plan: 'pro' }],
    ['an answer with a token, which has no plan', { auth: 'token' }, { state: 'working', plan: null }],
    ['nobody logged in', { auth: 'logged out' }, { state: 'not-logged-in', plan: null }],
    ['a request without a credential', { answers: [{ fixture: 'nologin' }] }, { state: 'not-logged-in', plan: 'pro' }],
    ['a refused token', { auth: 'token', answers: [{ fixture: 'badtoken' }] }, { state: 'not-answering', why: 'refused', plan: null }],
    ['another failure', { answers: [{ fixture: 'e500-2' }] }, { state: 'not-answering', why: 'no-reply', plan: 'pro' }],
    ['a login that costs dollars', { answers: [{ fixture: 'haiku', apiKeySource: 'ANTHROPIC_API_KEY' }] }, { state: 'not-answering', why: 'paid-login', plan: 'pro' }],
    ['an option it does not know', { answers: [{ unknownOption: true }] }, { state: 'not-answering', why: 'outdated', plan: 'pro' }],
    ['a version older than the oldest tried', { version: '2.1.344 (Claude Code)' }, { state: 'not-answering', why: 'outdated', plan: null }],
    ['the oldest tried version', { version: '2.1.345 (Claude Code)' }, { state: 'working', plan: 'pro' }],
  ])('after the test request, with %s', async (_name, scenario, expected) => {
    claude.play(scenario);
    expect(await test()).toEqual(expected);
  });

  it('asks no model with an old version or without a login', async () => {
    for (const scenario of [{ version: '1.9.999 (Claude Code)' }, { auth: 'logged out' as const }]) {
      claude.play(scenario);
      await test();
      expect(claude.asked()).toEqual([]);
    }
  });

  it('says not installed when there is no claude', async () => {
    const found = process.env.PATH;
    process.env.PATH = tmp;
    try {
      expect(await look()).toEqual({ state: 'not-installed', plan: null });
      expect(await test()).toEqual({ state: 'not-installed', plan: null });
    } finally {
      process.env.PATH = found;
    }
  });

  it('starts no program for /api/status', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/status' })).statusCode).toBe(200);
    expect(claude.calls()).toEqual([]);
  });

  it('puts a token and the raw error text into no answer and no log line', async () => {
    const lines: unknown[] = [];
    const spies = (['log', 'warn', 'error'] as const).map((name) => vi.spyOn(console, name).mockImplementation((...args) => void lines.push(args)));
    claude.play({ auth: 'token', answers: [{ fixture: 'badtoken', secret: SECRET }] });
    const answer = await test();
    spies.forEach((spy) => spy.mockRestore());

    expect(JSON.stringify([answer, lines])).not.toMatch(new RegExp(`${SECRET}|OAuth access token`));
  });
});
