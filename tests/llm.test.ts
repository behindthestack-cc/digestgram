import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
});
