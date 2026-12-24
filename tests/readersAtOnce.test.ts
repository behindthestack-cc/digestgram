import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartResult, ReadHooks, ReaderTask } from '../src/server/readers/read.js';
import type { ReaderPost } from '../src/server/readers/split.js';

/**
 * Readers ask twice as much at once, and wait out an endpoint that gets too many requests (#130). The
 * real gateway, with a fake fetch and a fake clock.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-atonce-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  fs
    .readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8')
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('apiKey: "${OPENROUTER_API_KEY}"', 'apiKey: "sk-or-invented-test"'),
);

let readParts: typeof import('../src/server/readers/read.js').readParts;
let readersAtOnce: typeof import('../src/server/readers/limits.js').readersAtOnce;
let chat: typeof import('../src/server/llm.js').chat;

beforeAll(async () => {
  ({ readParts } = await import('../src/server/readers/read.js'));
  ({ readersAtOnce } = await import('../src/server/readers/limits.js'));
  ({ chat } = await import('../src/server/llm.js'));
});

const task: ReaderTask<string> = {
  model: 'test/reader',
  temperature: 0,
  reasoningEffort: null,
  system: 's',
  user: (part) => part.map((p) => p.text).join(' '),
  maxTokens: () => 1000,
  check: (_, part) => ({ ok: true, rows: part.map((p) => p.text) }),
};
const part = (name: string): ReaderPost[] => [1, 2].map((i) => ({ postId: i, channelTgId: 'c', msgId: i, channel: 'C', date: 0, text: `${name}${i}` }));

const good = () =>
  new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 } }));
const tooMany = (after?: string) => new Response('{}', { status: 429, headers: after === undefined ? {} : { 'retry-after': after } });

/** When each request was sent, in seconds from the start, with what it asked. */
let sent: { at: number; user: string }[] = [];
let answer: (user: string, nth: number) => Response;
let started = 0;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-01T12:00:00Z') });
  started = Date.now();
  sent = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const user = JSON.parse(String(init.body)).messages.at(-1).content as string;
    sent.push({ at: (Date.now() - started) / 1000, user });
    return answer(user, sent.filter((s) => s.user === user).length);
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function read(parts: ReaderPost[][], over: Partial<ReadHooks<string>> = {}) {
  const done: PartResult<string>[] = [];
  const seen = { cost: 0, waits: 0, halved: 0, ended: false };
  const reading = readParts(parts, task, 8, {
    cancelled: () => false,
    charge: (u) => (seen.cost += u.costUsd),
    sentAgain: () => {},
    waiting: () => seen.waits++,
    halved: () => seen.halved++,
    done: (r) => done.push(r),
    ...over,
  }).then(() => (seen.ended = true));
  return { done, seen, reading };
}

describe('how many readers ask at once', () => {
  it('is twice llm.maxConcurrency, and one where that is one', () => {
    expect([1, 2, 4, 8].map(readersAtOnce)).toEqual([1, 4, 8, 16]);
  });
});

describe('a reader that is told that there are too many requests', () => {
  it('waits longer each time and reads the part once, paying once and halving nothing', async () => {
    answer = (_, nth) => (nth <= 5 ? tooMany() : good());
    const { done, seen, reading } = await read([part('a')]);
    await vi.runAllTimersAsync();
    await reading;
    expect(done).toMatchObject([{ state: 'read', rows: ['a1', 'a2'] }]);
    expect(sent).toHaveLength(6);
    const waits = sent.slice(1).map((s, i) => s.at - sent[i]!.at);
    [2, 4, 8, 16, 32].forEach((s, i) => expect(Math.floor(waits[i]!)).toBeGreaterThanOrEqual(s));
    expect(waits[4]).toBeLessThan(34);
    expect(seen).toMatchObject({ cost: 0.001, halved: 0, waits: 1 });
  });

  it.each([
    ['seconds', '30', 30],
    ['a date', 'Sun, 01 Mar 2026 12:00:45 GMT', 45],
    ['hours, which is cut', '7200', 120],
    ['nonsense, which is not taken', 'soon', 2],
  ])('waits as long as Retry-After says in %s', async (_, header, seconds) => {
    answer = (__, nth) => (nth === 1 ? tooMany(header) : good());
    const { reading } = await read([part('a')]);
    await vi.runAllTimersAsync();
    await reading;
    expect(sent[1]!.at).toBeGreaterThanOrEqual(seconds);
    expect(sent[1]!.at).toBeLessThan(seconds + 1);
  });

  it('gives a part up after five minutes of waiting, with the message of today, and reads the others', async () => {
    answer = (user) => (user === 'a1 a2' ? tooMany() : good());
    const { done, seen, reading } = await read([part('a'), part('b')]);
    await vi.runAllTimersAsync();
    await reading;
    expect(done.find((r) => r.number === 2)).toMatchObject({ state: 'read' });
    expect(done.find((r) => r.number === 1)).toMatchObject({ state: 'failed', error: expect.stringContaining('429') });
    const last = sent.at(-1)!.at;
    expect(last).toBeGreaterThanOrEqual(300);
    expect(last).toBeLessThan(310);
    expect(seen).toMatchObject({ cost: 0.001, halved: 0, waits: 1 });
  });

  it('ends a wait within a second of a cancel and leaves the part as never started', async () => {
    answer = () => tooMany('120');
    let cancelled = false;
    const { done, seen, reading } = await read([part('a')], { cancelled: () => cancelled });
    await vi.advanceTimersByTimeAsync(10_000);
    cancelled = true;
    await vi.advanceTimersByTimeAsync(1000);
    await reading;
    expect(seen.ended).toBe(true);
    expect(sent).toHaveLength(1);
    expect(done).toEqual([]);
  });

  it('is the only caller that waits: another request is sent four times as before', async () => {
    answer = () => tooMany('120');
    const asked = expect(chat({ model: 'test/writer', user: 'w' })).rejects.toThrow('429');
    await vi.runAllTimersAsync();
    await asked;
    expect(sent).toHaveLength(4);
    expect(sent.at(-1)!.at).toBeLessThan(12);
  });
});
