import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, vi } from 'vitest';

/**
 * Shared machinery of the structured chat golden test (spec #21). Per case it records, against
 * tests/golden/structured-chat/<site>/<case>.json:
 *  - the ordered outbound requests (URL and parsed body);
 *  - what the call site returned, or the exact message it threw;
 *  - the console.info and console.warn lines, in order.
 * The real model gateway runs against a stubbed global fetch. Set CAPTURE_GOLDEN=1
 * (scripts/capture-golden.ts) to write the files; without it a missing golden file fails.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden', 'structured-chat');
const CAPTURE = process.env.CAPTURE_GOLDEN === '1';

/** A throwaway config, so the oracle never reads the user's keys or data. Runs on import. */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-structured-chat-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session'))
    .replace('apiKey: "${OPENROUTER_API_KEY}"', 'apiKey: "sk-or-test"'),
);

// ------------------------------------------------------------------ upstream replies

/** One upstream HTTP reply. */
export interface Reply {
  status: number;
  body: unknown;
}

export const MODEL = 'oracle/model-a';

export interface UsageSpec {
  prompt: number;
  completion: number;
  cost: number;
}

/** A 200 reply whose assistant message holds `content`. */
export function answer(content: string, usage: UsageSpec = { prompt: 120, completion: 30, cost: 0.002 }, model = MODEL): Reply {
  return {
    status: 200,
    body: {
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
      usage: { prompt_tokens: usage.prompt, completion_tokens: usage.completion, cost: usage.cost },
      model,
    },
  };
}

/** A 200 reply with no content: the gateway retries it up to three times. */
export function emptyAnswer(): Reply {
  return {
    status: 200,
    body: {
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '' } }],
      usage: { prompt_tokens: 50, completion_tokens: 0, cost: 0 },
      model: MODEL,
    },
  };
}

export function httpError(status: number, message: string): Reply {
  return { status, body: { error: { message } } };
}

export const fenced = (json: string) => '```json\n' + json + '\n```';
export const inProse = (json: string) => `Sure, here is the result you asked for:\n${json}\nLet me know if you want changes.`;

/** The nine single-reply cases that every call site is run against. */
export interface SiteReplies {
  valid: string;
  /** JSON the site's own schema rejects (after normalisation, for the writer). */
  schemaBreak: string;
}

export interface MatrixCase {
  name: string;
  replies: Reply[];
}

export function matrix(site: SiteReplies): MatrixCase[] {
  return [
    { name: 'valid-json', replies: [answer(site.valid)] },
    { name: 'fenced-json', replies: [answer(fenced(site.valid))] },
    { name: 'json-in-prose', replies: [answer(inProse(site.valid))] },
    { name: 'invalid-json', replies: [answer('{"broken": [1, 2,, }')] },
    { name: 'schema-break', replies: [answer(site.schemaBreak)] },
    { name: 'no-json', replies: [answer('I am sorry, I cannot help with that request.')] },
    { name: 'empty-answer', replies: [emptyAnswer(), emptyAnswer(), emptyAnswer()] },
    { name: 'http-500-then-success', replies: [httpError(500, 'upstream exploded'), answer(site.valid)] },
    { name: 'http-400', replies: [httpError(400, 'bad request from oracle')] },
  ];
}

// ------------------------------------------------------------------ recorder

export interface RecordedRequest {
  url: string;
  body: unknown;
}

/**
 * Stubs the global fetch. Replies are served in order; once the queue is used up the last
 * reply repeats (a writer that is rejected twice sees the same answer twice).
 */
export function mockFetch(replies: Reply[]): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      requests.push({ url: String(url), body: JSON.parse(String(init.body)) });
      const reply = replies[Math.min(requests.length - 1, replies.length - 1)] as Reply;
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return requests;
}

export interface ConsoleLine {
  level: 'info' | 'warn';
  line: string;
}

/** Elapsed seconds in `[llm]` lines depend on the clock: they become `#.#s`. */
export function normaliseLine(line: string): string {
  return line.replace(/\b\d+\.\ds\b/g, '#.#s');
}

export function captureConsole(): ConsoleLine[] {
  const lines: ConsoleLine[] = [];
  const grab = (level: 'info' | 'warn') => (...args: unknown[]) => {
    lines.push({ level, line: normaliseLine(args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ')) });
  };
  vi.spyOn(console, 'info').mockImplementation(grab('info'));
  vi.spyOn(console, 'warn').mockImplementation(grab('warn'));
  return lines;
}

// ------------------------------------------------------------------ one case

export type Outcome = { returned: unknown } | { threw: string };

/**
 * Runs one call site against the queued replies with fake timers (backoff and empty-answer
 * pauses run instantly), a fixed Math.random and the console captured.
 */
export async function runCase(replies: Reply[], call: () => Promise<unknown>): Promise<{ requests: RecordedRequest[]; outcome: Outcome; console: ConsoleLine[] }> {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const lines = captureConsole();
  const requests = mockFetch(replies);
  try {
    const settled = call().then(
      (returned): Outcome => ({ returned }),
      (err): Outcome => ({ threw: err instanceof Error ? err.message : String(err) }),
    );
    await vi.runAllTimersAsync();
    const outcome = await settled;
    return { requests, outcome, console: lines };
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}

// ------------------------------------------------------------------ golden files

/** Maps and other non-JSON values become plain data, so the outcome can be stored. */
export function plain(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v === undefined ? '<undefined>' : v)),
  );
}

export function expectGolden(site: string, name: string, actual: unknown): void {
  const text = JSON.stringify(plain(actual), null, 2) + '\n';
  const dir = path.join(GOLDEN_DIR, site);
  const goldenFile = path.join(dir, `${name}.json`);
  if (CAPTURE) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(goldenFile, text);
    return;
  }
  if (!fs.existsSync(goldenFile)) {
    throw new Error(`Golden file missing: ${goldenFile}. Capture it with scripts/capture-golden.ts.`);
  }
  expect(JSON.parse(text)).toEqual(JSON.parse(fs.readFileSync(goldenFile, 'utf8')));
}
