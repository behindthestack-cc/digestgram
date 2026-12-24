import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noWaiting } from './helpers/noWaiting.js';

// A throwaway config so the test never reads the user's keys or data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-llm-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session'))
    .replace('apiKey: "${OPENROUTER_API_KEY}"', 'apiKey: "sk-or-test"'),
);

const { chat } = await import('../src/server/llm.js');
const { loadConfig } = await import('../src/server/config.js');

interface Reply {
  status?: number;
  body: unknown;
}

/** Answers each request from a queue and records the request bodies. */
function mockFetch(replies: Reply[]) {
  const bodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    const reply = replies[Math.min(bodies.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return bodies;
}

const emptyBecauseOfReasoning = {
  choices: [
    {
      finish_reason: 'length',
      message: { role: 'assistant', content: '', reasoning: 'thinking…'.repeat(50) },
    },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 8000, completion_tokens_details: { reasoning_tokens: 8000 } },
};

const goodAnswer = {
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"title":"ok"}' } }],
  usage: { prompt_tokens: 100, completion_tokens: 40, cost: 0.001 },
  model: 'minimax/minimax-m4',
};

describe('chat', () => {
  beforeEach(() => {
    loadConfig();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the configured reasoning effort', async () => {
    const bodies = mockFetch([{ body: goodAnswer }]);
    const res = await chat({ model: 'minimax/minimax-m4', user: 'hi', json: true });
    expect(res.text).toContain('ok');
    expect(bodies[0].reasoning).toEqual({ effort: 'low' });
    expect(bodies[0].response_format).toEqual({ type: 'json_object' });
  });

  it('lets a call override the effort, and omits it when null', async () => {
    const bodies = mockFetch([{ body: goodAnswer }, { body: goodAnswer }]);
    await chat({ model: 'm', user: 'hi', reasoningEffort: 'high' });
    await chat({ model: 'm', user: 'hi', reasoningEffort: null });
    expect(bodies[0].reasoning).toEqual({ effort: 'high' });
    expect(bodies[1].reasoning).toBeUndefined();
  });

  it('retries with a lower effort when the whole budget went into reasoning', async () => {
    // Regression: minimax/minimax-m4 spent every token on `reasoning` and returned no
    // content, which used to fail the run outright.
    const bodies = mockFetch([{ body: emptyBecauseOfReasoning }, { body: goodAnswer }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await chat({ model: 'minimax/minimax-m4', user: 'hi', maxTokens: 8000, reasoningEffort: 'high' });
    expect(res.text).toContain('ok');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].reasoning).toEqual({ effort: 'high' });
    expect(bodies[1].reasoning).toEqual({ effort: 'low' });
    // The budget must not grow just because the model was thinking.
    expect(bodies[1].max_tokens).toBe(8000);
    warn.mockRestore();
  });

  it('asks for no more than the model writes when it asks again with more room', async () => {
    const bodies = mockFetch([{ body: emptyBecauseOfReasoning }, { body: goodAnswer }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await chat({ model: 'm', user: 'hi', maxTokens: 8000, reasoningEffort: 'low', modelMaxOutput: 10_000 });
    expect(bodies.map((b) => b.max_tokens)).toEqual([8000, 10_000]);
    expect(JSON.stringify(bodies)).not.toContain('modelMaxOutput');
  });

  it('grows the budget when the answer itself was cut off', async () => {
    const cutOff = {
      choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '' } }],
      usage: { prompt_tokens: 100, completion_tokens: 8000, completion_tokens_details: { reasoning_tokens: 10 } },
    };
    const bodies = mockFetch([{ body: cutOff }, { body: goodAnswer }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await chat({ model: 'm', user: 'hi', maxTokens: 8000 });
    expect(bodies[1].max_tokens).toBe(16000);
    warn.mockRestore();
  });

  it('gives up with a diagnostic after three empty answers', async () => {
    mockFetch([{ body: emptyBecauseOfReasoning }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(chat({ model: 'minimax/minimax-m4', user: 'hi' })).rejects.toThrow(
      /empty response \(finish_reason=length, reasoning=\d+ chars \/ 8000 tokens, completion_tokens=8000, effort=low\)/,
    );
    warn.mockRestore();
  });

  // ---------------------------------------------------------------- the cost of failed attempts (#63)
  const emptyAndPaid = { ...emptyBecauseOfReasoning, usage: { ...emptyBecauseOfReasoning.usage, cost: 0.08 } };

  it('reports the usage of an empty first attempt together with the good one', async () => {
    mockFetch([{ body: emptyAndPaid }, { body: goodAnswer }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await chat({ model: 'm', user: 'hi' });
    expect(res.usage.inputTokens).toBe(200);
    expect(res.usage.outputTokens).toBe(8040);
    // Only the first of the two said how much of it was thinking.
    expect(res.usage.thinkingTokens).toBe(8000);
    expect(res.usage.costUsd).toBeCloseTo(0.081, 10);
  });

  it('counts the web searches of an empty attempt too', async () => {
    const searched = (body: typeof emptyAndPaid | typeof goodAnswer, n: number) => ({ ...body, usage: { ...body.usage, server_tool_use_details: { web_search_requests: n } } });
    mockFetch([{ body: searched(emptyAndPaid, 2) }, { body: searched(goodAnswer, 3) }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await chat({ model: 'm', user: 'hi', webSearch: true })).searchCount).toBe(5);
  });

  it('carries the usage of all three attempts on the error when every answer is empty', async () => {
    mockFetch([{ body: emptyAndPaid }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = await chat({ model: 'm', user: 'hi' }).catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/empty response/);
    expect(err).toMatchObject({ usage: { inputTokens: 300, outputTokens: 24000 } });
    expect((err as { usage: { costUsd: number } }).usage.costUsd).toBeCloseTo(0.24, 10);
  });

  it('carries the usage of an empty attempt when the retry is refused', async () => {
    mockFetch([{ body: emptyAndPaid }, { status: 400, body: { error: { message: 'refused' } } }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = await chat({ model: 'm', user: 'hi' }).catch((e: unknown) => e);
    expect(err).toMatchObject({ message: expect.stringContaining('refused the request, status 400'), status: 400, usage: { inputTokens: 100, outputTokens: 8000, costUsd: 0.08 } });
  });

  it('carries no usage on the error when nothing was answered', async () => {
    mockFetch([{ status: 400, body: { error: { message: 'refused' } } }]);
    const err = await chat({ model: 'm', user: 'hi' }).catch((e: unknown) => e);
    expect((err as { usage?: unknown }).usage).toBeUndefined();
  });

  // ---------------------------------------------------------------- answers cut off at the limit (#99)
  const half = (finish: string, extra: object = {}) => ({
    choices: [{ finish_reason: finish, message: { role: 'assistant', content: '{"title":"o' } }],
    usage: { prompt_tokens: 100, completion_tokens: 8000, cost: 0.02, ...extra },
  });

  it('reports that an answer was cut off, and at which limit', async () => {
    mockFetch([{ body: half('length') }]);
    expect((await chat({ model: 'm', user: 'hi', maxTokens: 8000 })).cutOff).toEqual({ maxTokens: 8000 });
    mockFetch([{ body: half('length') }]);
    expect((await chat({ model: 'm', user: 'hi' })).cutOff).toEqual({ maxTokens: null });
  });

  it('reports the limit of the attempt that answered, after an empty one took it higher', async () => {
    const emptyCut = { choices: [{ finish_reason: 'length', message: { content: '' } }], usage: { completion_tokens: 8000 } };
    mockFetch([{ body: emptyCut }, { body: half('length') }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await chat({ model: 'm', user: 'hi', maxTokens: 8000 })).cutOff).toEqual({ maxTokens: 16000 });
  });

  it('asks once, and names the price, when the caller asks for less itself and the answer is empty and full', async () => {
    noWaiting();
    const paid = { ...emptyBecauseOfReasoning, usage: { ...emptyBecauseOfReasoning.usage, cost: 0.0123 } };
    const bodies = mockFetch([{ body: paid }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = await chat({ model: 'm', user: 'hi', maxTokens: 8000, oneTry: true }).catch((e) => e);
    expect(bodies).toHaveLength(1);
    expect(err.cutOff).toEqual({ maxTokens: 8000 });
    expect(warn.mock.calls.join('\n')).toContain('$0.01230');
  });

  it('puts a price in the log for every paid answer, so that the log adds up to what was paid', async () => {
    noWaiting();
    const empty = { choices: [{ finish_reason: 'stop', message: { content: '' } }], usage: { completion_tokens: 3, cost: 0.002 } };
    mockFetch([{ body: empty }, { body: empty }, { body: goodAnswer }]);
    const lines: string[] = [];
    for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation((...said: unknown[]) => void lines.push(said.join(' ')));
    const { usage } = await chat({ model: 'm', user: 'hi' });
    const logged = lines.flatMap((l) => l.match(/\$(\d+\.\d+)/g) ?? []).reduce((sum, price) => sum + Number(price.slice(1)), 0);
    expect(logged).toBeCloseTo(usage.costUsd, 5);
    expect(usage.costUsd).toBeCloseTo(0.005, 6);
  });

  it('says nothing of a cut when the answer is complete', async () => {
    mockFetch([{ body: goodAnswer }]);
    expect(await chat({ model: 'm', user: 'hi', maxTokens: 8000 })).not.toHaveProperty('cutOff');
  });

  it('never takes a limit down when an empty answer is asked for again', async () => {
    const emptyCut = { choices: [{ finish_reason: 'length', message: { content: '' } }], usage: { completion_tokens: 40000 } };
    const bodies = mockFetch([{ body: emptyCut }, { body: goodAnswer }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await chat({ model: 'm', user: 'hi', maxTokens: 40000 });
    expect(bodies[1].max_tokens).toBe(40000);
  });

  it('says on the error of three empty answers whether the last one was cut off, and at which limit', async () => {
    noWaiting();
    const empty = (finish: string) => ({ choices: [{ finish_reason: finish, message: { content: '' } }], usage: { completion_tokens: 8000 } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch([{ body: empty('length') }]);
    expect(await chat({ model: 'm', user: 'hi', maxTokens: 8000 }).catch((e: unknown) => e)).toMatchObject({ cutOff: { maxTokens: 32000 } });
    mockFetch([{ body: empty('stop') }]);
    expect((await chat({ model: 'm', user: 'hi', maxTokens: 8000 }).catch((e: unknown) => e) as { cutOff?: unknown }).cutOff).toBeUndefined();
  });

  it('reads an answer behind the white space that OpenRouter sends while the model works', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`${'\n         \n'.repeat(50)}${JSON.stringify(goodAnswer)}`, { status: 200 })));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    expect((await chat({ model: 'm', user: 'hi' })).text).toBe('{"title":"ok"}');
  });

  it('claims no tokens of thinking when the endpoint sends null for them', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    mockFetch([{ body: half('length', { completion_tokens_details: { reasoning_tokens: null } }) }]);
    await chat({ model: 'm', user: 'hi', maxTokens: 8000 });
    expect(String(info.mock.calls[0]![0])).not.toContain('thinking');
  });

  it('logs the tokens of thinking when they are reported, and a cut, but no text of the answer', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    mockFetch([{ body: half('length', { completion_tokens_details: { reasoning_tokens: 6500 } }) }]);
    await chat({ model: 'm', user: 'hi', maxTokens: 8000 });
    mockFetch([{ body: goodAnswer }]);
    await chat({ model: 'm', user: 'hi' });
    const [cut, whole] = info.mock.calls.map(([line]) => String(line));
    expect(cut).toContain('8000 out tokens (6500 of them thinking)');
    expect(cut).toContain('cut off');
    expect(cut).not.toContain('title');
    expect(whole).not.toContain('thinking');
    expect(whole).not.toContain('cut off');
  });
});
