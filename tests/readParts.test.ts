import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Reading in parts apart from any question (#104): what the digest and the trial use as well. */

vi.mock('../src/server/llm.js', async (actual) => ({ ...(await actual<typeof import('../src/server/llm.js')>()), chat: vi.fn() }));

import { chat, LlmError } from '../src/server/llm.js';
import { readParts, type PartResult, type ReadHooks, type ReaderTask } from '../src/server/readers/read.js';
import type { ReaderPost } from '../src/server/readers/split.js';

const task: ReaderTask<string> = {
  model: 'm',
  temperature: 0,
  reasoningEffort: null,
  system: 's',
  user: (part) => part.map((p) => p.text).join(' '),
  maxTokens: () => 100,
  check: () => ({ ok: true, rows: ['row'] }),
};
const parts = Array.from({ length: 20 }, (_, i): ReaderPost[] => [{ postId: i, channelTgId: 'c', msgId: i, channel: 'C', date: 0, text: `t${i}` }]);
const hooks = (over: Partial<ReadHooks<string>> = {}): ReadHooks<string> => ({ cancelled: () => false, charge: () => {}, sentAgain: () => {}, done: () => {}, ...over });

beforeEach(() => {
  vi.mocked(chat).mockReset().mockImplementation(async () => ({ text: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } }));
});

it('asks for no further part, which would be paid for, once a part couldn’t be stored', async () => {
  const done = vi.fn().mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  await expect(readParts(parts, task, 3, hooks({ done }))).rejects.toThrow('database is locked');
  await new Promise((r) => setTimeout(r, 20));
  expect(chat).toHaveBeenCalledTimes(3);
});

it('never has more requests on their way than it may', async () => {
  let going = 0;
  let most = 0;
  vi.mocked(chat).mockImplementation(async () => {
    most = Math.max(most, ++going);
    await new Promise((r) => setTimeout(r, 1));
    going--;
    return { text: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.1 } };
  });
  const numbers: number[] = [];
  expect(await readParts(parts, task, 4, hooks({ done: ({ number }) => void numbers.push(number) }))).toEqual({ stopped: null });
  expect(most).toBe(4);
  expect(numbers.sort((a, b) => a - b)).toEqual(parts.map((_, i) => i + 1));
});

describe('a part whose answer is cut off', () => {
  const posts = (n: number): ReaderPost[] => Array.from({ length: n }, (_, i) => ({ postId: i + 1, channelTgId: 'c', msgId: i, channel: 'C', date: 0, text: `post ${i + 1}` }));
  const halving: ReaderTask<number> = { ...task, maxTokens: () => 16_000, check: (_, part) => ({ ok: true, rows: part.map((p) => p.postId) }) };
  const asked: { posts: number; maxTokens?: number; oneTry?: boolean }[] = [];
  /** Cuts off every request of more than `fits` posts, unless it has more room than the usual. */
  const fitting = (fits: number) =>
    vi.mocked(chat).mockImplementation(async (o) => {
      const n = o.user.split('post ').length - 1;
      asked.push({ posts: n, maxTokens: o.maxTokens, oneTry: o.oneTry });
      const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0.1 };
      if (n > fits) return { text: '{"findings":[{"post":1', model: 'm', usage, cutOff: { maxTokens: o.maxTokens ?? null } };
      return { text: '{}', model: 'm', usage };
    });

  const read = async (n: number, fits: number, over: Partial<ReadHooks<number>> = {}) => {
    asked.length = 0;
    fitting(fits);
    const results: (PartResult<number> & { posts: number })[] = [];
    const halved: [number, number, number][] = [];
    await readParts([posts(n)], halving, 1, {
      ...hooks(),
      halved: (_, { from, to }, at) => void halved.push([from, at, to]),
      done: (r, part) => void results.push({ ...r, posts: part.length }),
      ...over,
    } as ReadHooks<number>);
    return { results, halved };
  };

  it('is halved and each half asked with the same room, and gives the rows of both', async () => {
    const { results, halved } = await read(4, 2);
    expect(asked.map((a) => [a.posts, a.maxTokens, a.oneTry])).toEqual([[4, 16_000, true], [2, 16_000, true], [2, 16_000, true]]);
    expect(halved).toEqual([[0, 2, 4]]);
    expect(results).toMatchObject([{ state: 'read', rows: [1, 2, 3, 4], posts: 4, error: null }]);
  });

  it('of one post is asked once more with double the room', async () => {
    const { results } = await read(1, 0);
    expect(asked.map((a) => a.maxTokens)).toEqual([16_000, 32_000]);
    expect(results).toMatchObject([{ state: 'failed', cutOff: true }]);
  });

  // The upper bound: halved at most three times, 1+2+4+8 = 15 requests of the usual room, and a post that
  // is then alone once more with twice the room.
  it.each([
    [2, 3, 2],
    [8, 15, 8],
    [100, 15, 0],
  ])('that stays cut off, %i posts, costs %i requests of the usual room and %i of the double', async (n, usual, double) => {
    const { results } = await read(n, 0);
    expect(asked.filter((a) => a.maxTokens === 16_000)).toHaveLength(usual);
    expect(asked.filter((a) => a.maxTokens === 32_000)).toHaveLength(double);
    expect(asked).toHaveLength(usual + double);
    expect(asked.reduce((sum, a) => sum + a.maxTokens!, 0)).toBeLessThanOrEqual(15 * 16_000 + 8 * 32_000);
    expect(results).toMatchObject([{ state: 'failed' }]);
  });

  it('keeps what the halves that fit have, and says the part failed', async () => {
    const { results } = await read(4, 2);
    expect(results[0]!.state).toBe('read');
    asked.length = 0;
    vi.mocked(chat).mockImplementation(async (o) => {
      const text = o.user;
      const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0.1 };
      if (text.includes('post 4')) return { text: '{', model: 'm', usage, cutOff: { maxTokens: o.maxTokens ?? null } };
      return { text: '{}', model: 'm', usage };
    });
    const done: PartResult<number>[] = [];
    await readParts([posts(4)], halving, 1, hooks({ done: (r) => void done.push(r as unknown as PartResult<number>) }) as unknown as ReadHooks<number>);
    expect(done).toMatchObject([{ state: 'failed', rows: [1, 2, 3] }]);
  });

  it('asks no further half once the run is cancelled', async () => {
    let cancelled = false;
    await read(4, 2, {
      cancelled: () => cancelled,
      halved: () => {
        cancelled = true;
      },
    });
    expect(asked).toHaveLength(1);
  });
});

// A model that thinks to the limit every time would cost the bound of every part, one after another:
// about 24 USD for 1,015 posts against an estimate of at most 2.06 (#130).
describe('a reading that never fits', () => {
  const partsOf = (count: number, posts: number) =>
    Array.from({ length: count }, (_, p): ReaderPost[] =>
      Array.from({ length: posts }, (_, i) => ({ postId: p * 1000 + i, channelTgId: 'c', msgId: p * 1000 + i, channel: 'C', date: 0, text: `part${p} post ${i}` })),
    );
  const room: ReaderTask<string> = { ...task, maxTokens: () => 16_000 };
  const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0.1 };
  const cut = (maxTokens?: number) => ({ text: '{"findings":[', model: 'm', usage, cutOff: { maxTokens: maxTokens ?? null } });
  let sent: { part: string; maxTokens: number }[] = [];
  const answering = (answer: (o: { user: string; maxTokens?: number }) => Promise<unknown> | unknown) => {
    sent = [];
    vi.mocked(chat).mockImplementation(async (o) => {
      sent.push({ part: o.user.split(' ')[0]!, maxTokens: o.maxTokens! });
      await new Promise((r) => setTimeout(r, 1));
      return (await answer(o)) as Awaited<ReturnType<typeof chat>>;
    });
  };
  const read = async (all: ReaderPost[][], concurrency = 8) => {
    const results: PartResult<string>[] = [];
    const outcome = await readParts(all, room, concurrency, hooks({ done: (r) => void results.push(r) }));
    return { ...outcome, results };
  };

  it.each([
    [100, 15, 0],
    // Parts of few posts go down to single posts, which are asked once more with double the room.
    [8, 15, 8],
  ])('stops after three parts, %i posts each, so that 80 parts cost at most ten parts’ worth', async (posts, usual, double) => {
    answering((o) => cut(o.maxTokens));
    const { stopped, neverFits, results } = await read(partsOf(80, posts));
    expect(neverFits).toBe(true);
    expect(stopped).toMatch(/every answer of m was cut off or empty/i);
    // Three have ended when it stops; the eight that are asked at once are the most that were begun beside two of them.
    expect(new Set(sent.map((s) => s.part)).size).toBeLessThanOrEqual(10);
    expect(sent.filter((s) => s.maxTokens === 16_000).length).toBeLessThanOrEqual(10 * usual);
    expect(sent.filter((s) => s.maxTokens === 32_000).length).toBeLessThanOrEqual(10 * double);
    expect(sent.reduce((n, s) => n + s.maxTokens, 0)).toBeLessThanOrEqual(10 * (15 * 16_000 + 8 * 32_000));
    expect(results).toHaveLength(80);
    expect(results.filter((r) => r.state === 'not_reached').length).toBeGreaterThanOrEqual(70);
    expect(results.filter((r) => r.state === 'not_reached').every((r) => r.error === stopped)).toBe(true);
    expect(results.every((r) => r.state !== 'read')).toBe(true);
  });

  it('stops also where the answers come empty and the gateway gives up', async () => {
    answering(() => {
      throw new LlmError('Model m returned an empty response.', undefined, undefined, undefined, true);
    });
    const { neverFits, results } = await read(partsOf(40, 2), 1);
    expect(neverFits).toBe(true);
    expect(sent).toHaveLength(3);
    expect(results.map((r) => r.state).slice(0, 4)).toEqual(['failed', 'failed', 'failed', 'not_reached']);
  });

  it('goes on as before once any answer anywhere was usable', async () => {
    answering((o) => (o.user.startsWith('part0 ') ? { text: '{}', model: 'm', usage } : cut(o.maxTokens)));
    const { stopped, neverFits, results } = await read(partsOf(20, 1), 1);
    expect([stopped, neverFits]).toEqual([null, undefined]);
    expect(results.filter((r) => r.state === 'failed')).toHaveLength(19);
  });

  it('is not said of parts that failed for another reason', async () => {
    answering(() => {
      throw new LlmError('The model didn’t answer.', 500);
    });
    const { stopped, results } = await read(partsOf(10, 2), 1);
    expect(stopped).toBeNull();
    expect(results).toHaveLength(10);
    expect(sent).toHaveLength(10);
  });
});
