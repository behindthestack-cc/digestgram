import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claudeStandIn, type Scenario } from './helpers/claudeStandIn.js';
import { noWaiting } from './helpers/noWaiting.js';

/** A request whose model is on the Claude subscription (#288), with a stand-in for Claude Code. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-claude-gateway-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  fs
    .readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8')
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const { chat } = await import('../src/server/llm.js');
type Failed = InstanceType<typeof import('../src/server/llm.js').LlmError>;
const { loadConfig } = await import('../src/server/config.js');

const MODEL = 'claude-subscription/claude-haiku-5-5';
const claude = claudeStandIn();
afterAll(() => claude.remove());

const logged: string[] = [];
beforeEach(() => {
  loadConfig();
  logged.length = 0;
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(' ')));
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ask = (options: Partial<Parameters<typeof chat>[0]> = {}) => chat({ model: MODEL, system: 'You are a test.', user: 'Say ok.', ...options });
const failure = async (call: Promise<unknown>) => (await call.then(() => expect.fail('it did not fail'), (e: unknown) => e)) as Failed;

interface Row {
  name: string;
  scenario: Scenario;
  words: RegExp;
  /** A further request fails for the same cause. */
  stopsAll?: boolean;
  status?: number;
  noAnswer?: Failed['noAnswer'];
  /** How often Claude Code was started. */
  asked: number;
  limit?: Failed['usageLimit'];
}

const ROWS: Row[] = [
  { name: 'nobody logged in', scenario: { auth: 'logged out' }, words: /isn’t logged in/, stopsAll: true, asked: 1 },
  { name: 'a refused token', scenario: { answers: [{ fixture: 'badtoken' }] }, words: /login was refused/, stopsAll: true, asked: 1 },
  { name: 'a login that costs dollars', scenario: { answers: [{ fixture: 'haiku', apiKeySource: 'ANTHROPIC_API_KEY' }] }, words: /costs dollars/, stopsAll: true, asked: 1 },
  { name: 'the weekly limit', scenario: { answers: [{ fixture: 'weekly' }] }, words: /weekly usage limit.*until 2030-03-17 17:46 UTC/, stopsAll: true, asked: 1, limit: { window: 'seven_day', resetsAt: 1900000000 } },
  { name: 'the 5-hour limit', scenario: { answers: [{ fixture: 'fivehour' }] }, words: /5-hour usage limit/, stopsAll: true, asked: 1, limit: { window: 'five_hour', resetsAt: 1899600000 } },
  { name: 'an unknown model', scenario: { answers: [{ fixture: 'badmodel' }] }, words: /found no model “Claude Haiku 5\.5”.*Settings/, stopsAll: true, asked: 1 },
  { name: 'too many requests for a moment', scenario: { answers: [{ fixture: 'plain429-0' }] }, words: /too many requests/, status: 429, asked: 4 },
  { name: 'a failed service', scenario: { answers: [{ fixture: 'e500-2' }] }, words: /had a problem, status 500/, status: 500, asked: 4 },
  { name: 'an overloaded service', scenario: { answers: [{ fixture: 'e529-2' }] }, words: /had a problem, status 529/, status: 529, asked: 4 },
  { name: 'no network', scenario: { answers: [{ fixture: 'refused-2' }] }, words: /no connection could be opened in 4 tries/, noAnswer: 'not_connected', asked: 4 },
  { name: 'an end without a result', scenario: { answers: [{ fixture: 'refused' }] }, words: /ended before/, noAnswer: 'connection_lost', asked: 1 },
];

describe('a request on the Claude subscription', () => {
  it('is answered by Claude Code, which reads the prompt, and names its model with the prefix', async () => {
    claude.play({ answers: [{ fixture: 'haiku' }] });
    const res = await ask();
    expect(res).toMatchObject({ text: 'ok', model: MODEL });
    const [call] = claude.asked();
    expect(call!.stdin).toBe('Say ok.');
    expect(call!.args.slice(call!.args.indexOf('--model'), call!.args.indexOf('--model') + 2)).toEqual(['--model', 'claude-haiku-5-5']);
  });

  it.each(ROWS)('fails as OpenRouter’s would: $name', async ({ scenario, words, stopsAll, status, noAnswer, asked, limit }) => {
    noWaiting();
    claude.play(scenario);
    const err = await failure(ask());
    expect(err.message).toMatch(words);
    expect(err.message).toContain('Claude Code');
    expect([err.message, ...logged].join('\n')).not.toMatch(/OpenRouter|claude-subscription|simulated/);
    expect({ stopsAll: err.stopsAll, status: err.status, noAnswer: err.noAnswer, limit: err.usageLimit }).toEqual({ stopsAll, status, noAnswer, limit });
    expect(claude.asked()).toHaveLength(asked);
  });

  it('stops all where Claude Code isn’t installed', async () => {
    const kept = process.env.PATH;
    process.env.PATH = tmp;
    const err = await failure(ask().finally(() => (process.env.PATH = kept)));
    expect(err.message).toMatch(/Claude Code isn’t installed/);
    expect(err.stopsAll).toBe(true);
  });

  it('is ended at its time limit', async () => {
    claude.play({ answers: [{ hang: true }] });
    const err = await failure(ask({ timeoutMs: 3_000 }));
    expect(err.message).toMatch(/Claude Code gave no answer from Claude Haiku 5\.5 within 3 seconds/);
    expect(err.noAnswer).toBe('timed_out');
    expect(claude.asked()).toHaveLength(1);
  });
});
