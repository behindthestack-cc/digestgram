import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { appOf } from './helpers/appOf.js';
import { claudeStandIn, type Scenario } from './helpers/claudeStandIn.js';

/** The switch “Chat models” of Settings (#176), with a stand-in in place of `claude`. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-chat-models-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  fs
    .readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8')
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const { registerChatModels } = await import('../src/server/api/chatModels.js');

const claude = claudeStandIn();
let app: FastifyInstance;
beforeAll(async () => {
  app = appOf(registerChatModels);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  claude.remove();
});

const url = '/api/settings/chat-models';
const stored = async () => (await app.inject({ method: 'GET', url })).json();
const put = async (source: string) => {
  const res = await app.inject({ method: 'POST', url, payload: { source } });
  return { status: res.statusCode, ...res.json() };
};

beforeEach(async () => {
  claude.play({});
  await put('openrouter');
});

describe('the switch of the chat models', () => {
  it('is OpenRouter until it is turned on, and turning it back asks nothing of Claude Code', async () => {
    expect(await stored()).toEqual({ source: 'openrouter' });
    expect(claude.calls()).toEqual([]);
    expect(await put('claude')).toEqual({ status: 200, source: 'claude' });
    expect(await stored()).toEqual({ source: 'claude' });
    claude.play({});
    expect(await put('openrouter')).toEqual({ status: 200, source: 'openrouter' });
    expect(claude.calls()).toEqual([]);
  });

  it.each<[string, Scenario, RegExp]>([
    ['nobody logged in', { auth: 'logged out' }, /nobody is logged in/],
    ['a version older than the oldest tried', { version: '2.1.344 (Claude Code)' }, /too old/],
    ['a request without a credential', { answers: [{ fixture: 'nologin' }] }, /nobody is logged in/],
    ['a refused token', { auth: 'token', answers: [{ fixture: 'badtoken' }] }, /login or token was refused/],
    ['no answer', { answers: [{ fixture: 'e500-2' }] }, /did not answer/],
    ['a login that costs dollars', { answers: [{ fixture: 'haiku', apiKeySource: 'ANTHROPIC_API_KEY' }] }, /costs dollars/],
    ['an option it does not know', { answers: [{ unknownOption: true }] }, /too old/],
  ])('is refused with the reason with %s, and stays off', async (_name, scenario, reason) => {
    claude.play(scenario);
    const refused = await put('claude');
    expect(refused.status).toBe(400);
    expect(refused.error).toMatch(reason);
    expect(await stored()).toEqual({ source: 'openrouter' });
  });

  it('is refused when there is no claude at all', async () => {
    const found = process.env.PATH;
    process.env.PATH = tmp;
    try {
      expect((await put('claude')).error).toMatch(/not installed/);
    } finally {
      process.env.PATH = found;
    }
    expect(await stored()).toEqual({ source: 'openrouter' });
  });
});
