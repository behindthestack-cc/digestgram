import { z } from 'zod';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claudeStandIn, type Scenario } from './helpers/claudeStandIn.js';
import { noWaiting } from './helpers/noWaiting.js';
import { freePort, nodeArgs } from './helpers/serverProcess.js';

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
const { readParts } = await import('../src/server/readers/read.js');
type Failed = InstanceType<typeof import('../src/server/llm.js').LlmError>;
const { asJob } = await import('../src/server/stop.js');
const { loadConfig } = await import('../src/server/config.js');
const { clearUsage, usageStopView } = await import('../src/server/models/usageStop.js');
const { setSetting } = await import('../src/server/db.js');
const { setUsageStop } = await import('../src/server/appSettings.js');
const { priceOf } = await import('../src/server/selections/estimate.js');
const { mostOutputOf } = await import('../src/server/models/mostOutput.js');
const { failureWords } = await import('../src/server/filter/jev.js');

const MODEL = 'claude-subscription/claude-haiku-5-5';
const LIMIT_OF_TOKENS = 20;
const claude = claudeStandIn();
afterAll(() => claude.remove());

const logged: string[] = [];
beforeEach(() => {
  loadConfig();
  // What one test reached of the plan would hold back the next one's requests.
  clearUsage();
  setUsageStop({ on: true, percent: 80 });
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

/** Reads one part of these posts. */
const read = (...texts: string[]) => readWith({}, texts);
const readWith = ({ cancelled = () => false, asked = () => {} }: { cancelled?: () => boolean; asked?: () => void }, texts: string[]) =>
  readParts(
    [texts.map((text, i) => ({ postId: i + 1, channelTgId: '1', msgId: i + 1, channel: 'alpha', date: 1_700_000_000, text }))],
    {
      model: MODEL,
      temperature: 0,
      reasoningEffort: 'low',
      system: 'Read.',
      user: (part) => {
        asked();
        return part.map((p) => p.text).join(' ');
      },
      maxTokens: () => LIMIT_OF_TOKENS,
      check: () => ({ ok: false, reason: 'none' }),
    },
    1,
    { charge: () => {}, cancelled, sentAgain: () => {} },
  );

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

  it.each([
    ['low', { reasoningEffort: 'low' }],
    ['medium', { reasoningEffort: 'medium' }],
    ['high', { reasoningEffort: 'high' }],
    ['low', { reasoningEffort: 'minimal' }],
    // To answer without thinking outranks the effort, and Claude Code can't.
    ['low', { reasoningEffort: 'high', noThinking: true }],
  ] as const)('asks for %s effort with %o', async (effort, options) => {
    claude.play({});
    await ask(options);
    const { args } = claude.asked()[0]!;
    expect(args[args.indexOf('--effort') + 1]).toBe(effort);
  });

  it('asks for no effort where none is set', async () => {
    claude.play({});
    await ask({ reasoningEffort: null });
    expect(claude.asked()[0]!.args).not.toContain('--effort');
  });

  it.each([
    ['haiku', { weekUsed: 0.42, weekResetsAt: 1900000000, paidExtra: false }],
    ['warning', { weekUsed: 0.8, weekResetsAt: 1900000000, paidExtra: false }],
    ['overage', { weekUsed: 1, weekResetsAt: 1900000000, paidExtra: true }],
  ])('hands on what Claude Code says of the plan with the answer (%s), and counts no dollar', async (fixture, allowance) => {
    claude.play({ answers: [{ fixture }] });
    const res = await ask();
    expect(res).toMatchObject({ text: 'ok', allowance });
    expect(res.usage.costUsd).toBe(0);
    // One number of used tokens: everything read, cached or not, and everything written.
    expect(res.usage.subscriptionTokens).toBe(res.usage.inputTokens + res.usage.outputTokens);
    expect(res.usage.subscriptionTokens).toBeGreaterThan(0);
  });

  it('costs a known zero and has no longest answer known, without any list being asked', async () => {
    vi.stubGlobal('fetch', () => expect.fail('a list was asked'));
    expect(await priceOf(MODEL, 'chat')).toEqual({ prompt: 0, completion: 0 });
    expect(await mostOutputOf(MODEL)).toBeUndefined();
  });

  it('counts the searches and the tokens of the model that searched, and a search is no cut-off', async () => {
    claude.play({ answers: [{ fixture: 'search' }] });
    const res = await ask({ webSearch: true });
    expect(res.cutOff).toBeUndefined();
    expect(res.searchCount).toBe(1);
    // The helper's 14102 and 855 (255 thinking) on top of the main model's 4421 and 488 (105).
    expect(res.usage).toMatchObject({ inputTokens: 18523, outputTokens: 1343, thinkingTokens: 360, costUsd: 0 });
  });

  it('gives each address of the sources once, only what a page may link, and only what the search listed', async () => {
    claude.play({ answers: [{ fixture: 'search-strangers' }] });
    expect((await ask({ webSearch: true })).citations).toEqual([
      { url: 'https://wall.example/a', title: 'Wall again', content: '' },
      { url: 'http://untitled.example/', title: '', content: '' },
      { url: 'https://second.example/', title: 'Second', content: '' },
    ]);
  });

  it.each([
    ['resume-default', /^START\n\nFerries(?![\s\S]*highways)/, 704],
    ['cutoff', /^Ferries are among the oldest and most enduring forms of transport$/, 689],
  ])('is cut off at the first sign of it (%s), and gives the text so far', async (fixture, text, inputTokens) => {
    claude.play({ answers: [{ fixture }] });
    const res = await ask({ maxTokens: LIMIT_OF_TOKENS });
    expect(res.text).toMatch(text);
    expect(res.cutOff).toEqual({ maxTokens: LIMIT_OF_TOKENS });
    expect(res.usage).toMatchObject({ inputTokens, outputTokens: LIMIT_OF_TOKENS });
    expect(claude.asked().map((c) => c.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS)).toEqual(['20']);
  });

  it.each([
    ['with low effort where it was higher', { reasoningEffort: 'high' }, [['high', '20'], ['low', '20']]],
    ['with more room where it was low', { reasoningEffort: 'low' }, [['low', '20'], ['low', '40']]],
    // Claude Code was asked for low effort already.
    ['with more room where it should not think', { noThinking: true }, [['low', '20'], ['low', '40']]],
  ] as const)('that was cut off while thinking is asked again %s', async (_name, options, sent) => {
    noWaiting();
    claude.play({ answers: [{ fixture: 'cutoff-thinking' }, { fixture: 'haiku' }] });
    expect(await ask({ ...options, maxTokens: LIMIT_OF_TOKENS })).toMatchObject({ text: 'ok' });
    expect(claude.asked().map((c) => [c.args[c.args.indexOf('--effort') + 1], c.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS])).toEqual(sent);
  });

  it('says that Claude Code gave no text, also in the short words for a part of a job', async () => {
    claude.play({ answers: [{ fixture: 'haiku', text: '' }] });
    const err = await failure(ask({ attempts: 1 }));
    expect([err.message, failureWords(err)]).toEqual(Array(2).fill('Claude Code returned an empty response from Claude Haiku 5.5'));
  });

  it('halves a reader’s part whose answer is cut off', async () => {
    noWaiting();
    claude.play({ answers: [{ fixture: 'resume-default' }, { fixture: 'haiku' }] });
    await read('harbour', 'ferry');
    const sent = claude.asked().map((c) => c.stdin);
    expect(sent[0]).toBe('harbour ferry');
    expect(sent.slice(1).filter((s) => s.startsWith('harbour') && !s.includes('ferry')).length).toBeGreaterThan(0);
    expect(sent.slice(1).filter((s) => s.startsWith('ferry')).length).toBeGreaterThan(0);
  });

  it('says of a writer’s answer that stays cut off what its calls used, not that they cost nothing', async () => {
    claude.play({ answers: [{ fixture: 'cutoff' }] });
    const { chatJsonWithWriterLimit } = await import('../src/server/writerLimit.js');
    const err = await failure(chatJsonWithWriterLimit({ model: MODEL, user: 'Say ok.' }, z.object({}), { who: "The writer's" }));
    expect(err.message).toMatch(/Its calls cost [\d,]+ tokens on your Claude subscription\./);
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
    expect(logged.join()).not.toContain('sending the request again');
  });
});

describe('what holds back a request to the subscription', () => {
  /** The first answer with this, then ordinary ones. */
  const first = (answer: object) => claude.play({ answers: [{ fixture: 'haiku', ...answer }, { fixture: 'haiku' }] });
  const RESETS = 1900000000;

  it.each<[string, string, number, { on?: boolean; percent?: number }, boolean]>([
    // From 75% on Claude Code says `allowed_warning`, which is no limit: the share decides.
    ['a warning under the stop', 'warning', 0.76, {}, false],
    ['a warning over it', 'warning', 0.81, {}, true],
    ['exactly the stop', 'haiku', 0.8, {}, true],
    ['a share under a raised stop', 'haiku', 0.85, { percent: 90 }, false],
    ['a share over the stop turned off', 'haiku', 0.99, { on: false }, false],
  ])('%s: the next one', async (_name, fixture, weekUsed, stop, held) => {
    setUsageStop(stop);
    claude.play({ answers: [{ fixture, weekUsed }] });
    await ask();
    if (held) {
      const err = await failure(ask());
      expect(err.message).toContain('usage stop');
      expect(err.message).toContain('2030-03-17 17:46 UTC');
      expect(err).toMatchObject({ stopsAll: true, usageLimit: { window: 'seven_day', resetsAt: RESETS } });
    } else await ask();
    expect(claude.asked()).toHaveLength(held ? 1 : 2);
  });

  it.each(['weekly', 'fivehour', 'overage'])('a limit that is reached (%s), also with the stop turned off', async (fixture) => {
    setUsageStop({ on: false });
    claude.play({ answers: [{ fixture }] });
    await ask().catch(() => {});
    claude.play({});
    const err = await failure(ask());
    expect(err.message).toMatch(fixture === 'overage' ? /extra usage.*may still be paid/ : /usage limit.*Setup page/);
    expect(err.stopsAll).toBe(true);
    expect(claude.calls()).toEqual([]);
  });

  it('for a script that opened the database read-only, without losing its answer', async () => {
    // Modules of its own: a database once read-only stays so.
    vi.resetModules();
    const script = await import('../src/server/llm.js');
    (await import('../src/server/db.js')).openReadOnlyDb(path.join(tmp, 'test.sqlite'));
    claude.play({ answers: [{ fixture: 'haiku', weekUsed: 0.9 }, { fixture: 'haiku' }] });
    await script.chat({ model: MODEL, system: 'You are a test.', user: 'Say ok.' });
    await expect(script.chat({ model: MODEL, system: 'You are a test.', user: 'Say ok.' })).rejects.toThrow('usage stop');
    expect(claude.asked()).toHaveLength(1);
  });

  it('keeps the share that a refusal said, too', async () => {
    claude.play({ answers: [{ fixture: 'fivehour' }] });
    await failure(ask());
    expect(usageStopView()).toMatchObject({ used: 0.5, resetsAt: RESETS });
  });

  it('nothing of a moment’s refusal is kept', async () => {
    noWaiting();
    claude.play({ answers: [{ fixture: 'plain429-0' }] });
    await failure(ask());
    claude.play({});
    await ask();
  });

  it.each([
    ['the share', { fixture: 'haiku', weekUsed: 0.9 }],
    ['the reached limit', { fixture: 'weekly' }],
    ['the extra usage', { fixture: 'overage' }],
  ])('%s holds nothing after its reset time', async (_name, answer) => {
    claude.play({ answers: [{ ...answer, resetsAt: 1000000000 }] });
    await ask().catch(() => {});
    claude.play({});
    await ask();
  });

  it.each([
    ['keeps the highest share of a week, whatever order the answers come in', RESETS, 0.6],
    ['also where they say its reset time a second apart', RESETS + 1, 0.6],
    ['begins anew with the next week', RESETS + 7 * 86_400, 0.5],
  ])('%s', async (_name, resetsAt, used) => {
    claude.play({ answers: [{ fixture: 'haiku', weekUsed: 0.6 }, { fixture: 'haiku', weekUsed: 0.5, resetsAt }] });
    await ask();
    await ask();
    expect(usageStopView()).toMatchObject({ used, resetsAt });
  });

  it.each([
    ['usage:week', 'nonsense'],
    ['usage:week', '{"used":"most","resetsAt":1900000000}'],
    ['usage:reached', 'null'],
    ['usage:reached', '{"until":1900000000}'],
    ['config:usage.stopPercent', 'eighty'],
  ])('is as if nothing was stored where %s holds %s', async (key, value) => {
    claude.play({ answers: [{ fixture: 'haiku', weekUsed: 0.42 }] });
    setSetting(key, value);
    expect(usageStopView()).toMatchObject({ on: true, percent: 80, used: null, reachedUntil: null });
    await ask();
    expect(usageStopView().used).toBe(0.42);
    await ask();
  });

  it('is looked at again when a request that waited has its place, and the ones on their way finish', async () => {
    // Four places: a fifth request waits for one.
    loadConfig().llm.maxConcurrency = 2;
    first({ weekUsed: 0.9 });
    const results = await asJob(() => Promise.allSettled(Array.from({ length: 5 }, () => ask())));
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
    expect(claude.asked()).toHaveLength(4);
  });

  it('is looked at before a request waits for a place', async () => {
    loadConfig().llm.maxConcurrency = 1;
    claude.play({ answers: [{ fixture: 'haiku', weekUsed: 0.9 }, { hang: true, ignoreSigterm: true }] });
    await ask();
    clearUsage();
    const taken = asJob(() => ask({ timeoutMs: 4_000 })).catch(() => {});
    await vi.waitFor(() => expect(claude.asked()).toHaveLength(2), { timeout: 30_000 });
    setSetting('usage:reached', JSON.stringify({ resetsAt: RESETS }));
    const waiting = asJob(() => failure(ask()));
    const winner = await Promise.race([waiting.then(() => 'refused'), taken.then(() => 'the place was freed')]);
    expect(winner).toBe('refused');
    await taken;
  });
});

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('the programs that run for requests on the subscription', () => {
  const hanging = (user: string) => ask({ user, timeoutMs: 60_000 });
  /** Requests of one job, and what became of them. */
  const job = (count: number, user = 'job') => asJob(() => Promise.allSettled(Array.from({ length: count }, () => hanging(user))));
  const started = (user: string) => claude.asked().filter((c) => c.stdin === user);
  const seen = (user: string, count: number) => vi.waitFor(() => expect(started(user)).toHaveLength(count), { timeout: 30_000 });
  const end = (calls: { pid: number }[]) => calls.forEach(({ pid }) => process.kill(-pid, 'SIGKILL'));

  it('are at most 8 over all jobs, and the request of a page waits behind none of them', async () => {
    // Requests that couldn't start give their places back.
    const kept = process.env.PATH;
    process.env.PATH = tmp;
    await job(9).finally(() => (process.env.PATH = kept));

    claude.play({ answers: [{ hang: true }] });
    const jobs = [job(6), job(6)];
    await seen('job', 8);
    const page = Promise.allSettled([hanging('page')]);
    await seen('page', 1);
    expect(started('job')).toHaveLength(8);

    // The place of one that ends goes to one that waits.
    const [first, ...others] = started('job');
    end([first!]);
    await seen('job', 9);
    end(others);
    await seen('job', 12);
    end([...started('job').slice(8), ...started('page')]);
    await Promise.all([...jobs, page]);
  });

  it('are not started for a reading that was cancelled while it waited for a place', async () => {
    claude.play({ answers: [{ hang: true }] });
    const others = job(8);
    await seen('job', 8);
    let cancelled = false;
    let asked!: () => void;
    const waits = new Promise<void>((done) => (asked = done));
    const reading = asJob(() => readWith({ cancelled: () => cancelled, asked }, ['harbour']));
    await waits;
    await new Promise((r) => setImmediate(r));
    cancelled = true;
    end(started('job'));
    await Promise.all([others, reading]);
    expect(started('harbour')).toEqual([]);
  });

  it.each(['SIGTERM', 'SIGINT twice'])('are gone when the app is stopped by %s', async (how) => {
    claude.play({ answers: [{ hang: true, ignoreSigterm: true }] });
    const data = fs.mkdtempSync(path.join(tmp, 'server-'));
    const port = await freePort();
    const config = path.join(data, 'config.yaml');
    fs.writeFileSync(
      config,
      JSON.stringify({
        server: { port, publicDir: path.join(data, 'no-client') },
        storage: { dbPath: path.join(data, 'digestgram.sqlite'), sessionPath: path.join(data, 'telegram.session') },
      }),
    );
    const env = { ...process.env, CONFIG_PATH: config, DOTENV_CONFIG_PATH: path.join(data, 'no.env') };
    const server = spawn(process.execPath, nodeArgs('src/server/main.ts'), { env, stdio: 'ignore' });
    try {
      // The Setup page's test is a request the app sends Claude Code.
      await vi.waitFor(
        () => fetch(`http://127.0.0.1:${port}/api/version`).then((r) => expect(r.ok).toBe(true)),
        { timeout: 30_000, interval: 100 },
      );
      void fetch(`http://127.0.0.1:${port}/api/setup/claude-code/test`, { method: 'POST' }).catch(() => {});
      await vi.waitFor(() => expect(claude.asked()).toHaveLength(1), { timeout: 30_000 });
      const [call] = claude.asked();
      const gone = new Promise((resolve) => server.once('exit', resolve));
      if (how === 'SIGTERM') server.kill('SIGTERM');
      else {
        server.kill('SIGINT');
        // Later than what counts as the same Ctrl-C.
        await new Promise((r) => setTimeout(r, 1_000));
        server.kill('SIGINT');
      }
      await gone;
      await vi.waitFor(() => expect([running(call!.pid), running(call!.childPid!)]).toEqual([false, false]), { timeout: 10_000 });
      // The folder holds the system prompt.
      expect(fs.existsSync(path.dirname(call!.systemFile))).toBe(false);
    } finally {
      server.kill('SIGKILL');
    }
  });
});
