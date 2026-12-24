import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ChatOptions, ChatResult } from '../src/server/llm.js';

// A chat that answers from a queue (a ChatResult, or an Error to throw) and records its options.
const queue: Array<ChatResult | Error> = [];
const calls: ChatOptions[] = [];

vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: async (opts: ChatOptions) => {
      calls.push(opts);
      const next = queue.shift();
      if (!next) throw new Error('chat queue is empty');
      if (next instanceof Error) throw next;
      return next;
    },
  };
});

const { parseJsonReply, chatJson } = await import('../src/server/structuredChat.js');

const schema = z.object({ n: z.number() });

function answer(text: string, model = 'm1', inputTokens = 10, outputTokens = 5, costUsd = 0.5): ChatResult {
  return { text, model, usage: { inputTokens, outputTokens, costUsd } };
}

beforeEach(() => {
  queue.length = 0;
  calls.length = 0;
});

describe('parseJsonReply', () => {
  it('parses plain JSON and types the data by the schema output', () => {
    const r = parseJsonReply('{"n":1}', schema);
    expect(r).toEqual({ ok: true, data: { n: 1 } });
    if (r.ok) {
      const n: number = r.data.n;
      expect(n).toBe(1);
    }
  });

  it('reads fenced JSON', () => {
    expect(parseJsonReply('```json\n{"n":2}\n```', schema)).toEqual({ ok: true, data: { n: 2 } });
  });

  it('reads JSON inside prose', () => {
    expect(parseJsonReply('Sure! Here you go: {"n":3} Hope that helps.', schema)).toEqual({
      ok: true,
      data: { n: 3 },
    });
  });

  it('reports a reply with no JSON as unparseable with the extractor message', () => {
    expect(parseJsonReply('nothing here', schema)).toEqual({
      ok: false,
      kind: 'unparseable',
      message: 'Model reply contains no JSON.',
    });
  });

  it('reports malformed JSON as unparseable', () => {
    const r = parseJsonReply('{"n": 1,,}', schema);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe('unparseable');
      if (r.kind === 'unparseable') expect(r.message).toMatch(/^Model reply contains malformed JSON: /);
    }
  });

  it('reports a schema failure with the raw zod issues', () => {
    const expected = schema.safeParse({ n: 'x' });
    const r = parseJsonReply('{"n":"x"}', schema);
    expect(expected.success).toBe(false);
    expect(r).toEqual({
      ok: false,
      kind: 'schema',
      issues: expected.success ? [] : expected.error.issues,
    });
    if (!r.ok && r.kind === 'schema') expect(r.issues[0].path).toEqual(['n']);
  });

  it('normalises before validating', () => {
    const r = parseJsonReply('{"n":"7"}', schema, (v) => ({ n: Number((v as { n: string }).n) }));
    expect(r).toEqual({ ok: true, data: { n: 7 } });
  });

  it('reports a throwing normaliser as unparseable with its message', () => {
    const r = parseJsonReply('{"n":1}', schema, () => {
      throw new Error('cannot normalise');
    });
    expect(r).toEqual({ ok: false, kind: 'unparseable', message: 'cannot normalise' });
  });
});

describe('chatJson', () => {
  const base = { model: 'm', system: 'sys', user: 'ask', temperature: 0.3, maxTokens: 99 };

  it('returns the data, model and usage of a good first answer, not repaired', async () => {
    queue.push(answer('{"n":1}', 'served'));
    const r = await chatJson(base, schema, {});
    expect(r).toEqual({
      ok: true,
      data: { n: 1 },
      model: 'served',
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.5 },
      repaired: false,
    });
  });

  it('always sends json: true, even if the caller smuggles json: false', async () => {
    queue.push(answer('{"n":1}'));
    await chatJson({ ...base, json: false } as never, schema, {});
    expect(calls).toHaveLength(1);
    expect(calls[0].json).toBe(true);
    expect(calls[0]).toMatchObject(base);
  });

  it('defaults to zero rounds: a failure makes exactly one call and returns the failure', async () => {
    queue.push(answer('no json', 'mx'));
    const r = await chatJson(base, schema, {});
    expect(calls).toHaveLength(1);
    expect(r).toEqual({
      ok: false,
      kind: 'unparseable',
      message: 'Model reply contains no JSON.',
      model: 'mx',
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.5 },
    });
  });

  it('returns a schema failure with raw issues, model and usage', async () => {
    queue.push(answer('{"n":"x"}', 'ms'));
    const r = await chatJson(base, schema, { repair: { rounds: 0, prompt: () => 'unused' } });
    expect(calls).toHaveLength(1);
    expect(r.ok).toBe(false);
    if (!r.ok && r.kind === 'schema') {
      expect(r.issues[0].path).toEqual(['n']);
      expect(r.model).toBe('ms');
    } else {
      throw new Error('expected a schema failure');
    }
  });

  it('runs the normaliser before the schema', async () => {
    queue.push(answer('{"n":"4"}'));
    const r = await chatJson(base, schema, { normalize: (v) => ({ n: Number((v as { n: string }).n) }) });
    expect(r.ok && r.data).toEqual({ n: 4 });
  });

  it('repairs once: prompt gets the failure, options match apart from user, usage sums, repaired is true', async () => {
    queue.push(answer('garbage', 'first', 10, 5, 0.5), answer('{"n":2}', 'second', 20, 7, 0.25));
    const seen: unknown[] = [];
    const r = await chatJson(base, schema, {
      repair: {
        rounds: 1,
        prompt: (f) => {
          seen.push(f);
          return 'fix it';
        },
      },
    });
    expect(seen).toEqual([{ ok: false, kind: 'unparseable', message: 'Model reply contains no JSON.' }]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({ ...base, json: true });
    expect(calls[1]).toEqual({ ...base, json: true, user: 'fix it' });
    expect(r).toEqual({
      ok: true,
      data: { n: 2 },
      model: 'second',
      usage: { inputTokens: 30, outputTokens: 12, costUsd: 0.75 },
      repaired: true,
    });
  });

  it('with webSearch sums the search count over repair rounds and returns only the final answer\'s citations', async () => {
    queue.push(
      { ...answer('garbage'), searchCount: 2, citations: [{ url: 'https://one.example', title: 'One', content: 'first' }] },
      { ...answer('{"n":2}'), searchCount: 3, citations: [{ url: 'https://two.example', title: 'Two', content: 'second' }] },
    );
    const r = await chatJson({ ...base, webSearch: true }, schema, { repair: { rounds: 1, prompt: () => 'fix it' } });
    expect(r.ok && r.repaired).toBe(true);
    expect(r.searchCount).toBe(5);
    expect(r.citations).toEqual([{ url: 'https://two.example', title: 'Two', content: 'second' }]);
  });

  it('passes a schema failure with its issues to the prompt callback', async () => {
    queue.push(answer('{"n":"x"}'), answer('{"n":1}'));
    let got: { kind: string; issues?: unknown[] } | undefined;
    await chatJson(base, schema, {
      repair: {
        rounds: 1,
        prompt: (f) => {
          got = f as never;
          return 'again';
        },
      },
    });
    expect(got?.kind).toBe('schema');
    expect(got?.issues).toHaveLength(1);
  });

  it('does not repair a good first answer', async () => {
    queue.push(answer('{"n":1}'));
    const prompt = vi.fn(() => 'x');
    const r = await chatJson(base, schema, { repair: { rounds: 2, prompt } });
    expect(prompt).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(r.ok && r.repaired).toBe(false);
  });

  it('returns the last failure with summed usage and the last model when rounds run out', async () => {
    queue.push(answer('garbage', 'a', 1, 1, 1), answer('{"n":"x"}', 'b', 2, 2, 2), answer('still nothing', 'c', 4, 4, 4));
    const r = await chatJson(base, schema, { repair: { rounds: 2, prompt: () => 'retry' } });
    expect(calls).toHaveLength(3);
    expect(r).toEqual({
      ok: false,
      kind: 'unparseable',
      message: 'Model reply contains no JSON.',
      model: 'c',
      usage: { inputTokens: 7, outputTokens: 7, costUsd: 7 },
    });
  });

  it('reports repaired true when success comes on the third attempt', async () => {
    queue.push(answer('x'), answer('y'), answer('{"n":1}'));
    const r = await chatJson(base, schema, { repair: { rounds: 2, prompt: () => 'retry' } });
    expect(r.ok && r.repaired).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it('rethrows an error from chat on the first attempt unchanged', async () => {
    const boom = new Error('upstream 400');
    queue.push(boom);
    await expect(chatJson(base, schema, {})).rejects.toBe(boom);
  });

  it('rethrows an error from chat on the second attempt unchanged', async () => {
    const boom = new Error('upstream 500');
    queue.push(answer('garbage'), boom);
    await expect(
      chatJson(base, schema, { repair: { rounds: 1, prompt: () => 'retry' } }),
    ).rejects.toBe(boom);
    expect(calls).toHaveLength(2);
  });

  it('adds the paid first answer to an error from chat on the second attempt (#63)', async () => {
    const boom = Object.assign(new Error('three empty answers'), { usage: { inputTokens: 100, outputTokens: 50, costUsd: 2 } });
    queue.push(answer('garbage'), boom);
    const err = await chatJson(base, schema, { repair: { rounds: 1, prompt: () => 'retry' } }).catch((e: unknown) => e);
    expect(err).toBe(boom);
    expect(err).toMatchObject({ usage: { inputTokens: 110, outputTokens: 55, costUsd: 2.5 } });
  });

  it('leaves an error on the first attempt without a usage (#63)', async () => {
    queue.push(new Error('unreachable'));
    const err = await chatJson(base, schema, {}).catch((e: unknown) => e);
    expect((err as { usage?: unknown }).usage).toBeUndefined();
  });
});
