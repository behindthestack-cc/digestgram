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

const { chat, decide, extractJson, listModels, LlmError } = await import('../src/server/llm.js');
const { chatJsonWithWriterLimit } = await import('../src/server/writerLimit.js');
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
    ['403 Forbidden', 403, /refused the key, status 403/],
    ['402 Payment Required', 402, /account has no credit, status 402: add credit/],
    ['404 Not Found', 404, /found no model “some\/model”, status 404: check/],
    ['400 Bad Request', 400, /refused the request, status 400: check the model’s name.*fewer posts/],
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
    expect(err.message).toMatch(/couldn’t be reached.*4 tries \(ECONNREFUSED\).*llm\.baseUrl/);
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
    expect(err.message).toMatch(/connection to OpenRouter broke.*wasn’t sent again.*cost isn’t known/);
  });

  it('is not repeated after its time limit, which is named with its setting', async () => {
    const s = await server(() => {});
    getConfig().llm.requestTimeoutMs = 300;
    const err = await failure(ask());
    expect(s.count()).toBe(1);
    expect(err.noAnswer).toBe('timed_out');
    expect(err.message).toBe(
      'No answer came from OpenRouter within 0.3 seconds, the time limit of this request; it wasn’t sent again, ' +
        'and its cost isn’t known; to give it more time, raise llm.requestTimeoutMs in config.yaml and restart Digestgram',
    );
  });

  it('names no setting for a limit that is fixed in the code', async () => {
    await server(() => {});
    const err = await failure(chat({ model: 'm', user: 'hi', timeoutMs: 300 }));
    expect(err.message).toMatch(/within 0\.3 seconds.*cost isn’t known$/);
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
