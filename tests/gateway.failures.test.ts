import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noWaiting } from './helpers/noWaiting.js';

/** How a chat request fails (#98, #100): in the app's words, without the endpoint's, and not silently paid for again. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-failures-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session'))
    .replace('apiKey: "${OPENROUTER_API_KEY}"', 'apiKey: "sk-or-test"'),
);

const { chat, decide, extractJson, listModels, LlmError, verifyKey } = await import('../src/server/llm.js');
const { chatJsonWithWriterLimit } = await import('../src/server/writerLimit.js');
const { classifyWithJev } = await import('../src/server/pipeline/jev.js');
const { parseJsonReply, repairFor } = await import('../src/server/structuredChat.js');
const { loadConfig, getConfig } = await import('../src/server/config.js');
const { z } = await import('zod');

/** What an endpoint or a proxy in front of it might repeat. */
const ECHO = 'sk-or-test SECRET-POST-TEXT';
const logged: string[] = [];
const servers: (() => void)[] = [];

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
  for (const close of servers.splice(0)) close();
});

/** A real server on 127.0.0.1 that does `onRequest` with each request it gets. */
async function server(onRequest: (socket: net.Socket, n: number) => void): Promise<{ count: () => number }> {
  let requests = 0;
  const sockets = new Set<net.Socket>();
  const s = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('data', () => onRequest(socket, ++requests));
  });
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', done));
  getConfig().llm.baseUrl = `http://127.0.0.1:${(s.address() as net.AddressInfo).port}/api/v1`;
  servers.push(() => {
    for (const socket of sockets) socket.destroy();
    s.close();
  });
  return { count: () => requests };
}

/** An address that nothing listens on. */
async function nobody(): Promise<void> {
  const s = net.createServer();
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', done));
  getConfig().llm.baseUrl = `http://127.0.0.1:${(s.address() as net.AddressInfo).port}/api/v1`;
  await new Promise((done) => s.close(done));
}

const http = (status: string, body: string) => (socket: net.Socket) =>
  socket.end(`HTTP/1.1 ${status}\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
const json = (status: string, body: unknown) => http(status, JSON.stringify(body));
const good = json('200 OK', { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }], usage: {} });

const failure = async (call: Promise<unknown>) => (await call.then(() => expect.fail('it did not fail'), (e: unknown) => e)) as InstanceType<typeof LlmError>;
const ask = () => chat({ model: 'some/model', user: 'hi' });

describe('a refused request', () => {
  const cases: [string, number, RegExp][] = [
    ['401 Unauthorized', 401, /refused the key, status 401: check it on the Setup page/],
    ['403 Forbidden', 403, /refused the key or the text, status 403: check the key’s spending limit/],
    ['402 Payment Required', 402, /account has no credit, status 402: add credit/],
    ['404 Not Found', 404, /found no model “some\/model”, status 404: check/],
    ['400 Bad Request', 400, /refused the request, status 400: check the model’s name.*fewer posts/],
    ['408 Request Timeout', 408, /model took too long, status 408: try again/],
    ['429 Too Many Requests', 429, /too many requests, status 429: wait/],
    ['502 Bad Gateway', 502, /had a problem, status 502: try again later/],
  ];
  it.each(cases)('%s is said in words of the app', async (line, status, words) => {
    noWaiting();
    await server(json(line, { error: { message: ECHO } }));
    const err = await failure(ask());
    expect(err.message).toMatch(words);
    expect(err.status).toBe(status);
    expect([err.message, ...logged].join('\n')).not.toContain('SECRET');
  });

  it('keeps nothing of a body that is no JSON', async () => {
    await server(http('400 Bad Request', `<html>${ECHO}</html>`));
    expect((await failure(ask())).message).not.toContain('SECRET');
  });

  it('repeats 429 and 5xx three times, with a line in the log each time', async () => {
    noWaiting();
    const s = await server(json('500 Oops', { error: { message: ECHO } }));
    await failure(ask());
    expect(s.count()).toBe(4);
    expect(logged.filter((l) => /^\[llm\] some\/model: .*status 500.*sending the request again \([234] of 4\)/.test(l))).toHaveLength(3);
    expect(logged.join('\n')).not.toContain('SECRET');
  });
});

describe('a request without an answer', () => {
  it('is repeated when the connection could not be opened', async () => {
    noWaiting();
    await nobody();
    const err = await failure(ask());
    expect(err.noAnswer).toBe('not_connected');
    expect(err.message).toMatch(/couldn’t be reached.*4 tries, error ECONNREFUSED; .*llm\.baseUrl/);
    expect(logged.filter((l) => l.includes('sending the request again'))).toHaveLength(3);
  });

  it.each([
    ['closed before an answer', (socket: net.Socket) => socket.destroy()],
    ['reset before an answer', (socket: net.Socket) => socket.resetAndDestroy()],
    ['broken off halfway through the answer', (socket: net.Socket) => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n{"ch')],
  ])('is not repeated when the connection was %s', async (_name, breakIt) => {
    noWaiting();
    const s = await server(breakIt);
    const err = await failure(ask());
    expect(s.count()).toBe(1);
    expect(err.noAnswer).toBe('connection_lost');
    expect(err.message).toMatch(/connection broke before the answer was complete; what this request cost isn’t known$/);
  });

  it('is not repeated after its time limit, which is named with its setting', async () => {
    const s = await server(() => {});
    getConfig().llm.requestTimeoutMs = 300;
    const err = await failure(ask());
    expect(s.count()).toBe(1);
    expect(err.noAnswer).toBe('timed_out');
    expect(err.message).toBe(
      'OpenRouter gave no answer within 0.3 seconds, the time limit of this request; what it cost isn’t known; ' +
        'to give it more time, raise llm.requestTimeoutMs in config.yaml and restart Digestgram',
    );
  });

  describe('gets the time that its room for an answer takes', () => {
    /** The time limits, in minutes, of the requests that `call` sends to a server that never answers. */
    const limitsOf = async (call: () => Promise<unknown>) => {
      vi.useFakeTimers();
      try {
        const limits: number[] = [];
        vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => {
          const sent = Date.now();
          return new Promise((_, reject) => {
            signal!.addEventListener('abort', () => {
              limits.push((Date.now() - sent) / 60_000);
              reject(signal!.reason);
            });
          });
        });
        const err = failure(call());
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        return { limits, err: await err };
      } finally {
        vi.useRealTimers();
      }
    };

    it.each([
      [undefined, 3],
      [4_000, 3],
      [16_000, 8],
      [32_000, 16],
    ])('with %s tokens: %s minutes', async (maxTokens, minutes) => {
      const { limits } = await limitsOf(() => chat({ model: 'm', user: 'hi', maxTokens }));
      expect(limits).toEqual([minutes]);
    });

    it('and says from which value on the setting gives it more', async () => {
      const { err } = await limitsOf(() => chat({ model: 'm', user: 'hi', maxTokens: 16_000 }));
      expect(err.message).toBe(
        'OpenRouter gave no answer within 8 minutes, the time limit of this request; what it cost isn’t known; ' +
          'to give it more time, raise llm.requestTimeoutMs in config.yaml above 480000 and restart Digestgram',
      );
    });

    it('but never less than the user has set, nor another time than its caller has', async () => {
      getConfig().llm.requestTimeoutMs = 20 * 60_000;
      const { limits, err } = await limitsOf(() => chat({ model: 'm', user: 'hi', maxTokens: 16_000 }));
      expect(limits).toEqual([20]);
      expect(err.message).toMatch(/raise llm\.requestTimeoutMs in config\.yaml and restart/);
      expect((await limitsOf(() => chat({ model: 'm', user: 'hi', maxTokens: 16_000, timeoutMs: 60_000 }))).limits).toEqual([1]);
    });
  });

  it('names no setting for a limit that is fixed in the code', async () => {
    await server(() => {});
    const err = await failure(chat({ model: 'm', user: 'hi', timeoutMs: 300 }));
    expect(err.message).toMatch(/within 0\.3 seconds.*what it cost isn’t known$/);
  });

  it('names llm.writerTimeoutMs for a call with the writer’s limits', async () => {
    await server(() => {});
    getConfig().llm.writerTimeoutMs = 300;
    const err = await failure(chatJsonWithWriterLimit({ model: 'm', user: 'hi' }, z.object({}), { who: "The writer's" }));
    expect(err.message).toContain('llm.writerTimeoutMs');
  });

  it('names jev.requestTimeoutMs for a decision', async () => {
    const s = await server(() => {});
    getConfig().jev.requestTimeoutMs = 300;
    const err = await failure(decide({ model: 'j', state: {}, questions: {} }));
    expect(s.count()).toBe(1);
    expect(err.message).toContain('jev.requestTimeoutMs');
  });

  // Tried with a real silent server and shortened limits on Node 26: these are the errors that came.
  it.each([
    ['before the headers', async () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }))],
    [
      'within the body',
      async () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('terminated', { cause: { code: 'UND_ERR_BODY_TIMEOUT' } })) })),
    ],
  ])('says that Node’s own limit ended it %s, and names no setting', async (_name, silent) => {
    noWaiting();
    const fetchMock = vi.fn(silent);
    vi.stubGlobal('fetch', fetchMock);
    const err = await failure(chatJsonWithWriterLimit({ model: 'm', user: 'hi' }, z.object({}), { who: "The writer's" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(err.noAnswer).toBe('went_silent');
    expect(err.message).toMatch(/sent nothing for 5 minutes.*Node\.js.*no setting.*cost isn’t known/);
    expect(err.message).not.toContain('writerTimeoutMs');
  });

  it.each([
    ['an address without https://', () => (getConfig().llm.baseUrl = 'openrouter.ai/api/v1')],
    ['an address of another kind', () => (getConfig().llm.baseUrl = 'localhost:1234/v1')],
    ['an address with a password', () => (getConfig().llm.baseUrl = 'http://me:secret@127.0.0.1:9/v1')],
    ['a key with a typographic quote', () => (getConfig().llm.apiKey = 'sk-or-“test')],
    ['a key with a line break', () => (getConfig().llm.apiKey = 'sk-or\ntest')],
  ])('was never sent with %s, and nobody says it may have cost something', async (_name, breakIt) => {
    breakIt();
    for (const call of [ask, () => listModels(true)]) {
      const err = await failure(call());
      expect(err.noAnswer).toBe('not_connected');
      expect(err.message).toBe('OpenRouter wasn’t asked, because the request can’t be made: check the key on the Setup page and llm.baseUrl in config.yaml');
    }
    expect(logged).toEqual([]);
  });

  it('is said inside a sentence for a batch of Jev, once per batch', async () => {
    await server(() => {});
    getConfig().jev.requestTimeoutMs = 300;
    const errors: string[] = [];
    const brief = { topicStatement: 'Gardens', coverage: [], filterRules: [] } as unknown as Parameters<typeof classifyWithJev>[1];
    const outcome = await classifyWithJev([{ key: 'a', channel: 'c', text: 'tulips' }], brief, { onBatchError: ({ error }) => errors.push(error) });
    expect(outcome.failures).toBe(1);
    expect(errors).toEqual([expect.stringMatching(/^OpenRouter gave no answer within 0\.3 seconds.*jev\.requestTimeoutMs/)]);
  });

  it('carries what earlier answers of the same call cost', async () => {
    noWaiting();
    const s = await server((socket, n) => {
      if (n === 1) json('200 OK', { choices: [], usage: { prompt_tokens: 7, cost: 0.01 } })(socket);
      else socket.destroy();
    });
    const err = await failure(ask());
    expect(s.count()).toBe(2);
    expect(err).toMatchObject({ usage: { inputTokens: 7, costUsd: 0.01 } });
  });
});

describe('an error inside an answer with status 200', () => {
  it.each([
    ['in the body', { error: { message: ECHO, code: 502 }, choices: [] }],
    ['in a choice', { choices: [{ finish_reason: ECHO, error: { message: ECHO }, message: { content: '' } }] }],
  ])('%s is told without its words', async (_where, body) => {
    noWaiting();
    await server(json('200 OK', body));
    const err = await failure(ask());
    expect(err.message).toContain('provider error');
    expect([err.message, ...logged].join('\n')).not.toContain('SECRET');
  });
});

describe('the check of a key', () => {
  it.each([
    ['refuses it', json('401 Unauthorized', { error: { message: ECHO } })],
    ['answers with an error', json('200 OK', { error: { message: ECHO, code: ECHO } })],
    ['answers with something else', http('200 OK', `<html>${ECHO}</html>`)],
  ])('tells nothing of the endpoint’s text when it %s', async (_name, answer) => {
    noWaiting();
    await server(answer);
    const checked = await verifyKey();
    expect(checked).toMatchObject({ chat: { ok: false }, decisions: { ok: false } });
    expect([JSON.stringify(checked), ...logged].join('\n')).not.toMatch(/SECRET|sk-or-test/);
  });
});

describe('an answer that is no JSON', () => {
  const reply = '{"title": SECRET-POST-TEXT}';

  it('is told without the piece Node quotes, while the repair round still gets it', () => {
    let err: Error | undefined;
    try {
      extractJson(reply);
    } catch (e) {
      err = e as Error;
    }
    expect(err?.message).toBe('Model reply contains malformed JSON');
    const parsed = parseJsonReply(reply, z.object({}));
    expect(parsed).toMatchObject({ ok: false, message: 'Model reply contains malformed JSON' });
    if (!parsed.ok) expect(repairFor('Q').prompt(parsed)).toMatch(/malformed JSON: Unexpected token.*SECRET/);
  });
});

describe('the model list', () => {
  it('says in words of the app that an answer is not readable', async () => {
    await server(http('200 OK', `not json ${ECHO}`));
    expect((await failure(listModels(true))).message).toMatch(/^Could not list models: /);
    expect((await failure(listModels(true))).message).not.toContain('SECRET');
  });
});
