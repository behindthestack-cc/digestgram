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
    ['a refused token', { auth: 'token', answers: [{ fixture: 'badtoken' }] }, /login or token was refused/],
    ['no answer', { answers: [{ fixture: 'e500-2' }] }, /did not answer/],
    ['a login that costs dollars', { answers: [{ fixture: 'haiku', apiKeySource: 'ANTHROPIC_API_KEY' }] }, /costs dollars/],
    ['a reached limit', { answers: [{ fixture: 'weekly', resetsAt: 1900000000 }] }, /A usage limit of your plan is reached\. It resets on 2030-03-17 17:46 UTC\.$/],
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

const rolesUrl = '/api/settings/claude-models';
const roles = async () => (await app.inject({ method: 'GET', url: rolesUrl })).json().roles as Record<string, { model: string; usual: string }>;
const choose = async (role: string, model: string | null) => {
  const res = await app.inject({ method: 'POST', url: rolesUrl, payload: { role, model } });
  return { status: res.statusCode, ...res.json() };
};

describe('the Claude model of each role', () => {
  beforeEach(async () => {
    for (const role of ['reader', 'writer']) await choose(role, null);
    claude.play({});
  });

  it('is an exact version chosen per role, proven by one tiny request, and set back to the default without one', async () => {
    expect((await roles()).writer).toEqual({ model: 'claude-sonnet-5-5', usual: 'claude-sonnet-5-5' });
    expect((await choose('writer', 'claude-opus-5-6')).status).toBe(200);
    expect((await roles()).writer).toEqual({ model: 'claude-opus-5-6', usual: 'claude-sonnet-5-5' });
    expect((await roles()).reader!.model).toBe('claude-haiku-5-5');
    // The older order of a name, with a date.
    expect((await choose('reader', 'claude-3-5-haiku-20241022')).status).toBe(200);
    expect(claude.asked().map((c) => c.args[c.args.indexOf('--model') + 1])).toEqual(['claude-opus-5-6', 'claude-3-5-haiku-20241022']);
    claude.play({});
    expect((await choose('writer', null)).status).toBe(200);
    expect((await roles()).writer!.model).toBe('claude-sonnet-5-5');
    expect(claude.calls()).toEqual([]);
  });

  it.each([
    'sonnet',
    'latest',
    'claude-sonnet',
    'claude-3-5-sonnet-latest',
    'claude-3-5-latest',
    'claude-sonnet-5-5[1m]',
    'claude-subscription/claude-haiku-5-5',
  ])('refuses “%s”, which is no exact version, and asks nothing', async (model) => {
    const refused = await choose('reader', model);
    expect(refused.status).toBe(400);
    expect(refused.error).toContain('exact version');
    expect(refused.error).not.toContain('claude-subscription/');
    expect((await roles()).reader!.model).toBe('claude-haiku-5-5');
    expect(claude.calls()).toEqual([]);
  });

  it('names a model that the subscription can’t use, and keeps the old choice', async () => {
    await choose('reader', 'claude-opus-5-6');
    claude.play({ answers: [{ fixture: 'badmodel' }] });
    const refused = await choose('reader', 'claude-nothing-9-9');
    expect(refused.status).toBe(400);
    expect(refused.error).toContain('claude-nothing-9-9');
    expect(refused.error).toContain('no model of that name');
    expect((await roles()).reader!.model).toBe('claude-opus-5-6');
  });

  it('is tried although the usage stop holds back everything else', async () => {
    claude.play({ answers: [{ fixture: 'haiku', weekUsed: 0.95 }] });
    await choose('writer', 'claude-opus-5-6');
    claude.play({});
    expect((await choose('reader', 'claude-opus-5-6')).status).toBe(200);
    expect(claude.asked()).toHaveLength(1);
  });
});
