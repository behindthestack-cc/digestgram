// The one way Digestgram calls Claude Code, the `claude` program that its user installed and logged in to.
// What happened comes back as plain data: llm.ts is not imported here, so that it can import this file.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { getConfig } from '../config.js';
import { heldAtStop, isJob } from '../stop.js';
import { isWebUrl, readersAtOnce } from '../util.js';

/** The oldest version that was tried. */
export const OLDEST = [2, 1, 345] as const;
/** For `--version` and `auth status`, which ask nothing of anybody. */
const COMMAND_TIMEOUT_MS = 15_000;
/** How long a program may take to end after SIGTERM. */
const KILL_AFTER_MS = 5_000;

/**
 * The variables of the app's environment that the program gets. An allow-list, because `.env` is loaded into
 * the app's own environment: keys, addresses and logins in it can redirect or bill a request.
 */
const PASSED_ON = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TZ',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'NODE_EXTRA_CA_CERTS',
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN',
  // Windows
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE',
  'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES',
]);
const PASSED_ON_PREFIXES = ['LC_', 'XDG_', 'SSL_CERT_'];

function environment(maxTokens?: number): NodeJS.ProcessEnv {
  const passed = Object.entries(process.env).filter(([name]) => {
    const upper = name.toUpperCase();
    return PASSED_ON.has(upper) || PASSED_ON_PREFIXES.some((prefix) => upper.startsWith(prefix));
  });
  return {
    ...Object.fromEntries(passed),
    // The app repeats by itself.
    CLAUDE_CODE_MAX_RETRIES: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    ...(maxTokens === undefined ? {} : { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens) }),
  };
}

interface Ended {
  /** Null when a signal ended it. */
  code: number | null;
  stdout: string;
  stderr: string;
  /** Why it did not run to its own end. */
  cut: 'not-installed' | 'not-started' | 'timeout' | 'stopped' | null;
}

const NOT_STARTED: Ended = { code: null, stdout: '', stderr: '', cut: 'not-started' };

/** One start of the program. */
interface Start {
  /** `systemFile` is the file that holds `system`. */
  args: (systemFile: string) => string[];
  system?: string;
  input?: string;
  timeoutMs: number;
  maxTokens?: number;
  /** Is asked about every line, and ends the program when it says so. */
  stop?: (line: string) => boolean;
}

interface Program {
  folder: string;
  end: () => void;
  kill: () => void;
  closed: Promise<void>;
}

/** Those that run, so that none is left when the app stops, nor its folder. */
const running = new Set<Program>();
/** The app is stopping: none is started any more. */
let over = false;

/** Ends all programs and what they started, and waits for their end. None is started after this. */
export async function endClaudeCode(): Promise<void> {
  over = true;
  for (const program of running) program.end();
  await Promise.all([...running].map((program) => program.closed));
}

/** The same without waiting, for a process that ends now. */
export function killClaudeCode(): void {
  over = true;
  for (const { kill, folder } of running) {
    kill();
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // Windows keeps the folder of a program that is just ending.
    }
  }
}

/** Runs `claude` in an empty folder. It never throws: what the system refuses is a program that wasn't started. */
async function runProgram(start: Start): Promise<Ended> {
  if (over) return NOT_STARTED;
  let closed!: () => void;
  const program: Program = { folder: '', end: () => {}, kill: () => {}, closed: new Promise((done) => (closed = done)) };
  try {
    // Nothing is waited for until the program runs, so that a stop at any moment finds it and its folder.
    // Only the user can open the folder. Its path reaches the model, so it says nothing about the user or the project.
    program.folder = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-'));
    running.add(program);
    const cwd = path.join(program.folder, 'empty');
    const systemFile = path.join(program.folder, 'system.txt');
    fs.mkdirSync(cwd);
    if (start.system !== undefined) fs.writeFileSync(systemFile, start.system, { mode: 0o600 });
    return await untilItEnds(start, start.args(systemFile), cwd, program);
  } catch {
    return NOT_STARTED;
  } finally {
    if (program.folder) await fs.promises.rm(program.folder, { recursive: true, force: true }).catch(() => {});
    running.delete(program);
    closed();
  }
}

/**
 * The program gets a process group of its own, so that Ctrl-C reaches the app first and ending the program ends
 * what it started.
 */
function untilItEnds({ input = '', timeoutMs, maxTokens, stop }: Start, args: string[], cwd: string, program: Program): Promise<Ended> {
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd, env: environment(maxTokens), detached: true, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let cut: Ended['cut'] = null;
    let kill: NodeJS.Timeout | undefined;
    let unread = 0;

    const signal = (name: NodeJS.Signals) => {
      try {
        if (process.platform === 'win32' || child.pid === undefined) child.kill(name);
        else process.kill(-child.pid, name);
      } catch {
        // Gone already.
      }
    };
    const end = (why: Ended['cut']) => {
      if (cut) return;
      cut = why;
      signal('SIGTERM');
      kill = setTimeout(() => signal('SIGKILL'), KILL_AFTER_MS);
    };
    const limit = setTimeout(() => end('timeout'), timeoutMs);
    program.end = () => end('not-started');
    program.kill = () => signal('SIGKILL');

    // Before its pipes are touched: with too many files open there are none, and an error nobody hears ends the app.
    child.on('error', (err: NodeJS.ErrnoException) => (cut = err.code === 'ENOENT' ? 'not-installed' : 'not-started'));
    child.on('close', (code) => {
      clearTimeout(limit);
      clearTimeout(kill);
      // What it started can ignore SIGTERM and outlive it.
      if (kill) signal('SIGKILL');
      resolve({ code, stdout, stderr, cut });
    });

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      for (let next = stdout.indexOf('\n', unread); next >= 0; next = stdout.indexOf('\n', unread)) {
        if (stop?.(stdout.slice(unread, next))) end('stopped');
        unread = next + 1;
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    // A program that ends without reading its input breaks the pipe; how it ended says what happened.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

let taken = 0;
const waiting: (() => void)[] = [];

/**
 * Runs `work`, a request of a job only once fewer than `readersAtOnce` requests of jobs run, over all jobs. The
 * request of a page waits for none.
 */
async function inAPlace<T>(work: () => Promise<T>): Promise<T> {
  if (!isJob()) return work();
  // A place that ends goes straight to the longest waiting.
  if (taken >= readersAtOnce(getConfig().llm.maxConcurrency)) await new Promise<void>((free) => waiting.push(free));
  else taken++;
  try {
    await heldAtStop();
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else taken--;
  }
}

const unknownOption = (ended: Ended) => ended.code !== 0 && ended.stderr.includes('error: unknown option');

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The events of the program that are read here. Everything else in them is left alone. */
const initEvent = z.object({ type: z.literal('system'), subtype: z.literal('init'), apiKeySource: z.string() });
const tokenCount = z.object({
  input_tokens: z.number(),
  cache_creation_input_tokens: z.number().nullish(),
  cache_read_input_tokens: z.number().nullish(),
  output_tokens: z.number(),
  output_tokens_details: z.object({ thinking_tokens: z.number().nullish() }).nullish(),
});
/** What one model used over the whole run. The one that searches the web for another stands only here. */
const modelCount = z.object({
  inputTokens: z.number(),
  cacheCreationInputTokens: z.number().nullish(),
  cacheReadInputTokens: z.number().nullish(),
  outputTokens: z.number(),
  thinkingTokens: z.number().nullish(),
  webSearchRequests: z.number().nullish(),
});
const resultEvent = z.object({
  type: z.literal('result'),
  modelUsage: z.record(z.string(), modelCount).nullish(),
  is_error: z.boolean(),
  result: z.string().optional(),
  usage: tokenCount.nullish(),
  api_error: z.string().nullish(),
  api_error_status: z.number().nullish(),
});
const assistantEvent = z.object({
  type: z.literal('assistant'),
  message: z.object({
    model: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
    usage: tokenCount.nullish(),
  }),
});
/** A `tool_result` is what a tool gave back; a `text` is Claude Code's own request to go on with an answer that was cut off. */
const userEvent = z.object({ type: z.literal('user'), message: z.object({ content: z.array(z.object({ type: z.string(), content: z.unknown().optional() })) }) });
const link = z.object({ title: z.string().catch(''), url: z.string() });
const window = z.object({ utilization: z.number().nullish(), resetsAt: z.number().nullish() });
const rateLimitEvent = z.object({
  type: z.literal('rate_limit_event'),
  rate_limit_info: z.object({
    rateLimitType: z.string().nullish(),
    resetsAt: z.number().nullish(),
    isUsingOverage: z.boolean().nullish(),
    unifiedWindows: z.object({ seven_day: window.nullish() }).nullish(),
  }),
});
type RateLimit = z.infer<typeof rateLimitEvent>['rate_limit_info'];
type Result = z.infer<typeof resultEvent>;

/** Why a request has no answer. Never the program's own words, which can hold a token. */
export type ClaudeFailure =
  | 'not-installed'
  | 'unknown-option'
  | 'paid-login'
  | 'not-logged-in'
  | 'refused'
  | 'usage-limit'
  | 'unknown-model'
  | 'too-many'
  | 'service'
  | 'not-connected'
  | 'timeout'
  | 'no-result'
  | 'failed';

/** Which limit of the user's plan is reached, and until when; times are in seconds since 1970. */
export interface UsageLimit {
  window?: string;
  resetsAt?: number;
}

export type ClaudeReply =
  /** `cutOff`: it was longer than its limit, and `text` is what had been written by then. */
  | { ok: true; text: string; usage: ClaudeUsage; cutOff?: true; allowance?: ClaudeAllowance; search?: ClaudeSearch }
  /** `status` is HTTP's, where the program says one. */
  | { ok: false; failure: ClaudeFailure; status?: number; limit?: UsageLimit; allowance?: ClaudeAllowance };

interface ClaudeUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
}

/** Of a request with the web search. */
interface ClaudeSearch {
  /** Each address once, and only those a page may link. Titles and addresses are of strangers' pages. */
  sources: { url: string; title: string }[];
  count: number;
}

export type ClaudeEffort = 'low' | 'medium' | 'high';

/** What Claude Code says about the user's plan while it answers. */
export interface ClaudeAllowance {
  /** The used share of the weekly limit, from 0 to 1. */
  weekUsed?: number;
  /** Seconds since 1970. */
  weekResetsAt?: number;
  /** The request is paid as extra usage, in dollars. */
  paidExtra: boolean;
  /** With `paidExtra`: the limit that is reached. */
  reached?: UsageLimit;
}

export interface ClaudeRequest {
  system: string;
  prompt: string;
  model: string;
  timeoutMs: number;
  /** The longest answer, thinking included. */
  maxTokens?: number;
  /** `low` when left out; null sends none. */
  effort?: ClaudeEffort | null;
  /** The one tool that a request can get. */
  webSearch?: boolean;
}

/** Every part of what was read counts, whether it was cached or not. */
function usageOf(count: z.infer<typeof tokenCount> | null | undefined): ClaudeUsage {
  if (!count) return { inputTokens: 0, outputTokens: 0 };
  const thinking = count.output_tokens_details?.thinking_tokens;
  return {
    inputTokens: count.input_tokens + (count.cache_creation_input_tokens ?? 0) + (count.cache_read_input_tokens ?? 0),
    outputTokens: count.output_tokens,
    ...(thinking == null ? {} : { thinkingTokens: thinking }),
  };
}

/** The tokens of all models of a search, the one that did the searching included, and how often it searched. */
function searchUsage({ modelUsage, usage }: Result): { usage: ClaudeUsage; count: number } {
  const models = Object.values(modelUsage ?? {});
  const sum = (of: (model: z.infer<typeof modelCount>) => number | null | undefined) => models.reduce((total, model) => total + (of(model) ?? 0), 0);
  if (!models.length) return { usage: usageOf(usage), count: 0 };
  return {
    usage: {
      inputTokens: sum((m) => m.inputTokens + (m.cacheCreationInputTokens ?? 0) + (m.cacheReadInputTokens ?? 0)),
      outputTokens: sum((m) => m.outputTokens),
      thinkingTokens: sum((m) => m.thinkingTokens),
    },
    count: sum((m) => m.webSearchRequests),
  };
}

/**
 * The sources in what the search gave back: its first `Links:` line, or none where it says that it found none.
 * What follows is written from strangers' pages, so a later line of that look is theirs.
 */
function linksIn(content: unknown): ClaudeSearch['sources'] {
  if (typeof content !== 'string') return [];
  const found = z.array(z.unknown()).safeParse(json(/^(?:No links found\.|Links: (.*))$/m.exec(content)?.[1] ?? ''));
  return (found.data ?? []).flatMap((entry) => {
    const source = link.safeParse(entry).data;
    return source && isWebUrl(source.url) ? [source] : [];
  });
}

/** What a program that ran but has no answer says about the cause. */
function failureOfResult(result: Result): ClaudeFailure {
  if (result.api_error === 'no_credential') return 'not-logged-in';
  if (result.api_error === 'usage_limit_reached') return 'usage-limit';
  if (result.api_error === 'connection_failed') return 'not-connected';
  const status = result.api_error_status ?? 0;
  if (status === 401) return 'refused';
  if (status === 404) return 'unknown-model';
  if (status === 429) return 'too-many';
  return status >= 500 ? 'service' : 'failed';
}

/** How it ended, when it did not give an answer. */
function failureOf(result: Result | undefined, ended: Ended): ClaudeFailure {
  if (ended.cut === 'not-installed' || ended.cut === 'timeout') return ended.cut;
  if (unknownOption(ended)) return 'unknown-option';
  if (result?.is_error) return failureOfResult(result);
  return ended.cut === 'not-started' ? 'failed' : 'no-result';
}

/** What the lines of one run say. */
interface Seen {
  keySource?: string;
  result?: Result;
  limit?: RateLimit;
  /** The answer's text and what its first piece read and wrote, as far as it came. */
  text: string;
  first?: z.infer<typeof tokenCount>;
  cutOff?: boolean;
  /** By address. */
  sources: Map<string, ClaudeSearch['sources'][number]>;
}

function readPiece(seen: Seen, event: unknown): void {
  const written = assistantEvent.safeParse(event).data?.message;
  // `<synthetic>`: Claude Code's own words about an error.
  if (!written || written.model === '<synthetic>') return;
  seen.first ??= written.usage ?? undefined;
  seen.text += written.content.map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join('');
}

function readSources(seen: Seen, event: unknown): void {
  for (const part of userEvent.safeParse(event).data?.message.content ?? []) {
    if (part.type !== 'tool_result') continue;
    for (const source of linksIn(part.content)) seen.sources.set(source.url, source);
  }
}

function read(seen: Seen, line: string): void {
  // What follows a sign of a cut-off is a piece of its own, which lines already received can hold.
  if (seen.cutOff) return;
  const event = json(line);
  seen.keySource = initEvent.safeParse(event).data?.apiKeySource ?? seen.keySource;
  seen.result = resultEvent.safeParse(event).data ?? seen.result;
  seen.limit = rateLimitEvent.safeParse(event).data?.rate_limit_info ?? seen.limit;
  readPiece(seen, event);
  readSources(seen, event);
  const goesOn = userEvent.safeParse(event).data?.message.content.some((part) => part.type === 'text');
  seen.cutOff ||= goesOn || seen.result?.api_error === 'max_output_tokens';
}

const limitOf = (limit: RateLimit | undefined): UsageLimit => ({ window: limit?.rateLimitType ?? undefined, resetsAt: limit?.resetsAt ?? undefined });

/** A status such as `allowed_warning` or `rejected` says nothing here: only a result says that a limit is reached. */
function allowanceOf(limit: RateLimit | undefined): { allowance?: ClaudeAllowance } {
  if (!limit) return {};
  const week = limit.unifiedWindows?.seven_day;
  return {
    allowance: {
      ...(week?.utilization == null ? {} : { weekUsed: week.utilization }),
      ...(week?.resetsAt == null ? {} : { weekResetsAt: week.resetsAt }),
      paidExtra: limit.isUsingOverage === true,
      ...(limit.isUsingOverage === true ? { reached: limitOf(limit) } : {}),
    },
  };
}

/**
 * The answer so far. What it wrote by then isn't said reliably, so it counts as the limit; and all of it as
 * thinking where no text came.
 */
function cutOffReply({ text, first, limit }: Seen, maxTokens: number | undefined): ClaudeReply {
  const { inputTokens, outputTokens } = usageOf(first);
  const written = maxTokens ?? outputTokens;
  const usage = { inputTokens, outputTokens: written, ...(text ? {} : { thinkingTokens: written }) };
  return { ok: true, text, cutOff: true, usage, ...allowanceOf(limit) };
}

/** The arguments of one request. No tool, unless it searches the web; then that one, which also has to be allowed. */
function argumentsFor(systemFile: string, model: string, effort: ClaudeEffort | null, webSearch: boolean): string[] {
  return [
    '-p', '--tools', webSearch ? 'WebSearch' : '', '--system-prompt-file', systemFile, '--restricted', '--strict-mcp-config', '--disable-slash-commands',
    '--no-session-persistence', ...(effort === null ? [] : ['--effort', effort]), '--model', model, '--output-format', 'stream-json', '--verbose',
    // Last, because it takes every word that follows.
    ...(webSearch ? ['--allowedTools', 'WebSearch'] : []),
  ];
}

function answerOf(seen: Seen, result: Result, webSearch: boolean): ClaudeReply {
  const reply = { ok: true, text: result.result ?? '', ...allowanceOf(seen.limit) } as const;
  if (!webSearch) return { ...reply, usage: usageOf(result.usage) };
  const { usage, count } = searchUsage(result);
  return { ...reply, usage, search: { sources: [...seen.sources.values()], count } };
}

function replyOf(seen: Seen, ended: Ended, webSearch: boolean): ClaudeReply {
  const { keySource, result, limit } = seen;
  if (!ended.cut && keySource === 'none' && result && !result.is_error) return answerOf(seen, result, webSearch);
  const failure = failureOf(result, ended);
  const status = result?.api_error_status ?? undefined;
  return {
    ok: false,
    failure,
    ...(status ? { status } : {}),
    ...(failure === 'usage-limit' ? { limit: limitOf(limit) } : {}),
    ...allowanceOf(limit),
  };
}

/**
 * One request, without settings or a saved session, and without tools unless it searches the web. `beforeStart` is
 * called once the request has its place; where it throws, nothing is started.
 */
export const askClaudeCode = (request: ClaudeRequest, beforeStart?: () => void): Promise<ClaudeReply> =>
  inAPlace(() => {
    beforeStart?.();
    return runRequest(request);
  });

async function runRequest({ system, prompt, model, timeoutMs, maxTokens, effort = 'low', webSearch = false }: ClaudeRequest): Promise<ClaudeReply> {
  const seen: Seen = { text: '', sources: new Map() };
  // Any key is paid for in dollars, so such a program is ended before it asks.
  const paid = () => seen.keySource !== undefined && seen.keySource !== 'none';
  const ended = await runProgram({
    // A file, because one argument holds no more than 128 KB on Linux.
    args: (systemFile) => argumentsFor(systemFile, model, effort, webSearch),
    system,
    input: prompt,
    timeoutMs,
    maxTokens,
    stop: (line) => {
      read(seen, line);
      // The first sign that an answer was cut off ends the program: what follows would lose its beginning.
      return paid() || seen.cutOff === true;
    },
  });
  if (paid()) return { ok: false, failure: 'paid-login' };
  return seen.cutOff && seen.keySource === 'none' ? cutOffReply(seen, maxTokens) : replyOf(seen, ended, webSearch);
}

const authStatus = z.object({ loggedIn: z.boolean(), subscriptionType: z.string().optional() });

export type ClaudeInstall =
  | { found: 'not-installed' | 'outdated' | 'broken' | 'logged-out' }
  /** `plan` is null with a token, where Claude Code doesn't say it. */
  | { found: 'logged-in'; plan: string | null };

const isOld = (version: number[]) => {
  const first = OLDEST.findIndex((part, i) => version[i] !== part);
  return first >= 0 && (version[first] as number) < (OLDEST[first] as number);
};

/** What `claude --version` and `claude auth status` say, without asking a model. */
export async function claudeCodeInstall(): Promise<ClaudeInstall> {
  const version = await runProgram({ args: () => ['--version'], timeoutMs: COMMAND_TIMEOUT_MS });
  if (version.cut === 'not-installed') return { found: 'not-installed' };
  const numbers = /^(\d+)\.(\d+)\.(\d+)/.exec(version.stdout)?.slice(1).map(Number);
  if (version.code !== 0 || !numbers) return { found: 'broken' };
  if (isOld(numbers)) return { found: 'outdated' };

  // Ends with exit 1 when nobody is logged in, and still prints its JSON.
  const auth = await runProgram({ args: () => ['auth', 'status'], timeoutMs: COMMAND_TIMEOUT_MS });
  const status = authStatus.safeParse(json(auth.stdout)).data;
  if (!status) return { found: unknownOption(auth) ? 'outdated' : 'broken' };
  if (!status.loggedIn) return { found: 'logged-out' };
  return { found: 'logged-in', plan: status.subscriptionType ?? null };
}
