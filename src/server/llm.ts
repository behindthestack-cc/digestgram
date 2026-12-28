import { effectiveEffort, globalEffort } from './appSettings.js';
import { getConfig } from './config.js';
import { moreTime, refusedRequest, whatHappened } from './failureWords.js';
import { openRouterKey } from './secrets.js';
import { heldAtStop, unlessStopped } from './stop.js';
import { moreRoom, timeToFill, type CutOff } from './outputLimit.js';
import { addUsage, withPaidUsage, zeroUsage, type Usage } from './usage.js';
import type { LookupSource } from '../shared/planner.js';
import type { ReasoningEffort } from '../shared/types.js';

/**
 * Why a request got no answer. `not_connected` cost nothing: nothing was sent. The other three may
 * have been answered and paid for; the gateway doesn't send them again, its caller may.
 */
export type NoAnswer =
  | 'not_connected'
  | 'connection_lost'
  /** The time limit of the request, which a setting may raise. */
  | 'timed_out'
  /** Node's own limit on silence, which none does. */
  | 'went_silent';

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Only when every answer was empty and the last one was cut off at the output limit. */
    readonly cutOff?: CutOff,
    readonly noAnswer?: NoAnswer,
    /** Every answer had no text. */
    readonly empty?: boolean,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export { addUsage, zeroUsage, type Usage };

function requireKey(): string {
  const key = openRouterKey();
  if (!key) throw new LlmError('OpenRouter API key is not configured.', 401);
  return key;
}

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${requireKey()}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': 'http://127.0.0.1:4477',
    'X-Title': 'Digestgram',
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The code of the cause when nothing of the request can have been sent, otherwise null.
 *
 * Node's fetch gives nearly every failure as "fetch failed" with a `cause`. Tried against local
 * servers with Node 26:
 * - before anything was sent: ECONNREFUSED with syscall `connect` (an AggregateError of those when
 *   the name has several addresses), ENOTFOUND with `getaddrinfo`, "bad port", a TLS handshake that
 *   failed (ERR_SSL_WRONG_VERSION_NUMBER, a refused certificate, or ECONNRESET "before secure TLS
 *   connection was established"), and undici's UND_ERR_CONNECT_TIMEOUT;
 * - after the request went out, or possibly: `read ECONNRESET` (also when the server closes at once),
 *   `write EPIPE`, UND_ERR_SOCKET "other side closed" (before the headers or halfway through the
 *   body, which then says "terminated"), an HTTPParserError, and Node's limits on silence (see
 *   `noAnswerCame`).
 * Whatever isn't in the first list counts as sent.
 */
function notConnected(cause: any): string | null {
  if (!cause) return null;
  if (Array.isArray(cause.errors)) {
    const codes = cause.errors.map(notConnected);
    return codes.length > 0 && codes.every(Boolean) ? codes[0] : null;
  }
  const code = String(cause.code ?? '');
  if (cause.syscall === 'connect' || cause.syscall === 'getaddrinfo') return code;
  if (code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ERR_SSL_WRONG_VERSION_NUMBER' || /CERT|^UNABLE_TO_VERIFY/.test(code)) return code;
  if (cause.message === 'bad port') return 'bad port';
  if (String(cause.message).includes('before secure TLS connection was established')) return code;
  return null;
}

/** A request's time limit, with the setting that raises it; a limit fixed in the code has none. */
interface TimeLimit {
  ms: number;
  setting?: string;
  /** The limit is longer than the setting, which gives more time only above it. */
  aboveSetting?: boolean;
}

/** The time limit of a chat request: what the user has set, or more where its room for an answer takes longer to fill. */
function limitFor(maxTokens: number | null): TimeLimit {
  const set = { ms: getConfig().llm.requestTimeoutMs, setting: 'llm.requestTimeoutMs' };
  const needed = timeToFill(maxTokens ?? 0);
  return needed > set.ms ? { ...set, ms: needed, aboveSetting: true } : set;
}

function inPlainUnits(ms: number): string {
  const [n, unit] = ms % 60_000 === 0 ? [ms / 60_000, 'minute'] : [ms / 1000, 'second'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function timedOut({ ms, setting, aboveSetting }: TimeLimit): LlmError {
  const words =
    `OpenRouter gave no answer within ${inPlainUnits(ms)}, the time limit of this request; ` +
    `what it cost isn’t known${setting ? moreTime(setting, aboveSetting ? ms : undefined) : ''}`;
  return new LlmError(words, undefined, undefined, 'timed_out');
}

/**
 * The error for a request that may have been sent and wasn't answered. Node's fetch has two limits
 * of its own, 300 seconds each: until the headers are there, and between two pieces of the body.
 * They can end a request before a longer limit of the app does.
 */
function noAnswerCame(err: unknown): LlmError {
  const { code } = ((err as Error).cause ?? {}) as { code?: string };
  if (code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT') {
    return new LlmError(
      'OpenRouter sent nothing for 5 minutes, and Node.js, which Digestgram runs on, gives up then; ' +
        'no setting changes that, so choose a faster model if it happens again; what this request cost isn’t known',
      undefined,
      undefined,
      'went_silent',
    );
  }
  return new LlmError(
    'OpenRouter’s connection broke before the answer was complete; what this request cost isn’t known',
    undefined,
    undefined,
    'connection_lost',
  );
}

/** Fetch refuses such an address or key before it opens a connection, in words that may hold the key. */
function assertSendable(url: string, headers: Record<string, string>): void {
  try {
    if (/^https?:/.test(new Request(url, { headers }).url)) return;
  } catch {
    /* said below */
  }
  throw new LlmError(
    'OpenRouter wasn’t asked, because the request can’t be made: check the key on the Setup page and llm.baseUrl in config.yaml',
    undefined,
    undefined,
    'not_connected',
  );
}

const TRIES = 4;

/**
 * For a caller that rather waits than gives up where the endpoint says that it gets too many requests
 * (429): the readers, whose limit may be counted by the minute. Such a wait is no try.
 */
export interface Patience {
  /** Ends a wait: the request is given up with `GivenUp`. */
  cancelled(): boolean;
  /** A wait begins. */
  waiting(): void;
}

/** The wait was ended by the caller before the request was answered. Nothing was paid for it. */
export class GivenUp extends LlmError {}

/** The longest that one request is waited for, all its waits together, without what sets them apart. */
const MOST_PATIENCE_MS = 5 * 60_000;
/** A longer Retry-After is cut to this. */
const LONGEST_RETRY_AFTER_MS = 2 * 60_000;
/** 2 seconds, then twice as long each time, up to this; longer where a Retry-After asks for it. */
const LONGEST_WAIT_MS = 60_000;
const CANCEL_SEEN_MS = 250;

/** What a Retry-After header asks for, in seconds or as a date; 0 where it says nothing usable. */
function retryAfterMs(header: string | null): number {
  if (header === null) return 0;
  const ms = /^\s*\d+(\.\d+)?\s*$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(ms) ? 0 : Math.min(Math.max(ms, 0), LONGEST_RETRY_AFTER_MS);
}

async function waitUnlessGivenUp(ms: number, patience: Patience): Promise<void> {
  for (let left = ms; ; left -= CANCEL_SEEN_MS) {
    if (patience.cancelled()) throw new GivenUp('The wait for the model’s endpoint was ended.', 429);
    if (left <= 0) return;
    await sleep(Math.min(left, CANCEL_SEEN_MS));
  }
}

/**
 * Sends one request. It is sent again, up to TRIES times in all, only after 429, 5xx or a connection
 * that couldn't be opened; after its time limit or a lost connection the model may have answered and
 * been paid, so the caller decides. With `patience`, a 429 is waited out, up to MOST_PATIENCE_MS.
 */
async function postJson(url: string, body: { model: string; [key: string]: unknown }, limit: TimeLimit, patience?: Patience): Promise<any> {
  const init = { method: 'POST', headers: headers(), body: JSON.stringify(body) };
  assertSendable(url, init.headers);
  let patienceLeft = MOST_PATIENCE_MS;
  let longer = 2000;
  for (let attempt = 1; ; ) {
    await heldAtStop();
    /** What the endpoint's Retry-After says; null unless its refusal is one to wait out. */
    let retryAfter: number | null = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limit.ms);
    let failure: LlmError;
    let why: string;
    try {
      let res: Response | null = null;
      try {
        res = await fetch(url, { ...init, signal: controller.signal });
      } catch (err) {
        if (controller.signal.aborted) throw timedOut(limit);
        const code = notConnected((err as Error).cause);
        if (code === null) throw noAnswerCame(err);
        why = `OpenRouter couldn’t be reached (${code})`;
        failure = new LlmError(
          `OpenRouter couldn’t be reached: no connection could be opened in ${TRIES} tries, error ${code}; ` +
            'check your internet connection and llm.baseUrl in config.yaml',
          undefined,
          undefined,
          'not_connected',
        );
      }
      if (res) {
        let text: string;
        try {
          text = await res.text();
        } catch (err) {
          // A refusal is known by its status; an accepted request whose answer is missing is not.
          if (res.ok) throw controller.signal.aborted ? timedOut(limit) : noAnswerCame(err);
          text = '';
        }
        if (res.ok) return parseOrNull(text);
        failure = new LlmError(refusedRequest(res.status, body.model), res.status);
        if (res.status !== 429 && res.status < 500) throw failure;
        if (res.status === 429 && patience) retryAfter = retryAfterMs(res.headers.get('retry-after'));
        why = `status ${res.status}, ${whatHappened(res.status)}`;
      }
    } finally {
      clearTimeout(timer);
      await heldAtStop(); // a job doesn't hear how the request ended
    }
    if (retryAfter !== null && patience) {
      if (patienceLeft <= 0) throw failure!;
      const wait = Math.min(Math.max(retryAfter, longer), patienceLeft);
      longer = Math.min(2 * longer, LONGEST_WAIT_MS);
      patienceLeft -= wait;
      console.warn(`[llm] ${body.model}: ${why!}; waiting ${Math.round(wait / 1000)}s before asking again`);
      patience.waiting();
      // Up to a quarter more, so that those refused at the same moment don't all come back at the same moment.
      await waitUnlessGivenUp(wait * (1 + Math.random() / 4), patience);
      continue;
    }
    if (attempt === TRIES) throw failure!;
    console.warn(`[llm] ${body.model}: ${why!}; sending the request again (${attempt + 1} of ${TRIES})`);
    await sleep(1200 * 2 ** (attempt - 1) + Math.random() * 400);
    attempt++;
  }
}

function parseOrNull(text: string): any {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ chat

export interface ChatOptions {
  model: string;
  system?: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  /** Ask the provider for a JSON object response (ignored by models that do not support it). */
  json?: boolean;
  /**
   * Without it the limit is llm.requestTimeoutMs, or longer where `maxTokens` takes longer to write,
   * and the message of a timeout names that setting. A caller that passes another setting's value
   * names it itself (see writerLimit.ts).
   */
  timeoutMs?: number;
  /** Overrides llm.reasoningEffort for this call. */
  reasoningEffort?: ReasoningEffort | null;
  /** Ask a model that may, to answer without thinking. It outranks `reasoningEffort`. */
  noThinking?: boolean;
  /** Let the model search the web (OpenRouter's `openrouter:web_search` server tool). */
  webSearch?: boolean;
  /** How often it is asked in all while the answer is empty; 3 when left out. With 1 it costs at most what one answer does. */
  attempts?: number;
  /**
   * The caller asks again in its own way when the answer didn't fit, with less to do: an answer
   * that was cut off, or empty because all its room went into thinking, isn't asked for again here
   * with more room or less effort.
   */
  oneTry?: boolean;
  /** The most tokens the model writes, where that is known: asking again with more room stops there. */
  modelMaxOutput?: number;
}

/** A `url_citation` annotation of a web-searched answer. */
export type Citation = LookupSource;

export interface ChatResult {
  text: string;
  /** Summed over all attempts: an empty answer that was retried was paid for too. */
  usage: Usage;
  model: string;
  /**
   * Only when the answer was cut off at the output limit (`finish_reason=length`), with the limit of
   * that attempt. The text may still be complete.
   */
  cutOff?: CutOff;
  /** Only with `webSearch`: the answer's url citations. */
  citations?: Citation[];
  /** Only with `webSearch`: `usage.server_tool_use_details.web_search_requests`, summed like `usage`. */
  searchCount?: number;
}

function urlCitations(message: any): Citation[] {
  const out: Citation[] = [];
  for (const a of Array.isArray(message?.annotations) ? message.annotations : []) {
    const c = a?.type === 'url_citation' ? a.url_citation : null;
    if (c && typeof c.url === 'string') {
      out.push({
        url: c.url,
        title: typeof c.title === 'string' ? c.title : '',
        content: typeof c.content === 'string' ? c.content : '',
      });
    }
  }
  return out;
}

/** `finish_reason` comes from the endpoint: only a plain word of it is repeated. */
const finishReason = (value: unknown): string =>
  value == null ? 'none' : typeof value === 'string' && /^[a-z_]{1,30}$/.test(value) ? value : 'other';

/** That the answer carried an error, with its status when it is one; never its words. */
function providerError(error: any): string | null {
  if (!error) return null;
  const code = error.code;
  return Number.isInteger(code) && code >= 100 && code < 600 ? `provider error, status ${code}` : 'provider error';
}

/** Asks again while the answer is empty, up to `attempts`. An error it throws carries what the attempts cost (`paidUsage`). */
export async function chat(opts: ChatOptions, patience?: Patience): Promise<ChatResult> {
  const cfg = getConfig();
  const messages: { role: string; content: string }[] = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  messages.push({ role: 'user', content: opts.user });

  const body: Record<string, unknown> = {
    model: opts.model,
    messages,
    temperature: opts.temperature ?? cfg.llm.temperature,
  };
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  if (opts.json) body.response_format = { type: 'json_object' };
  if (opts.webSearch) {
    body.tools = [
      { type: 'openrouter:web_search', parameters: { engine: 'exa', max_results: 5, max_total_results: 15 } },
    ];
  }

  // Reasoning models must be told how hard to think. Left alone, minimax/minimax-m4 puts
  // every completion token into `reasoning`, stops on finish_reason=length and returns an
  // empty `content` — which used to fail the whole run.
  let effort: string | null = opts.noThinking ? 'none' : effectiveEffort(opts.reasoningEffort);
  if (effort) body.reasoning = { effort };

  const url = `${cfg.llm.baseUrl.replace(/\/$/, '')}/chat/completions`;

  let diagnostic = 'no choices in the response';
  let spent = zeroUsage;
  let searches = 0;
  let cutOff: CutOff | undefined;
  const attempts = opts.attempts ?? 3;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const started = Date.now();
    const maxTokens = typeof body.max_tokens === 'number' ? body.max_tokens : null;
    const limit = opts.timeoutMs === undefined ? limitFor(maxTokens) : { ms: opts.timeoutMs };
    const res = await postJson(url, body as { model: string }, limit, patience).catch((err: unknown) => {
      throw withPaidUsage(err, spent);
    });
    const elapsed = Date.now() - started;
    const choice = res?.choices?.[0];
    const message = choice?.message ?? {};
    const text = typeof message.content === 'string' ? message.content : '';
    const usage = res?.usage ?? {};
    const thinking = usage.completion_tokens_details?.reasoning_tokens;
    spent = addUsage(spent, {
      inputTokens: Number(usage.prompt_tokens ?? 0),
      outputTokens: Number(usage.completion_tokens ?? 0),
      costUsd: Number(usage.cost ?? 0),
      ...(thinking == null ? {} : { thinkingTokens: Number(thinking) }),
    });
    searches += Number(usage.server_tool_use_details?.web_search_requests ?? 0);
    cutOff = choice?.finish_reason === 'length' ? { maxTokens } : undefined;
    if (text.trim()) {
      console.info(
        `[llm] ${opts.model}: ${Number(usage.prompt_tokens ?? 0)} in / ${Number(usage.completion_tokens ?? 0)} out tokens` +
          `${thinking == null ? '' : ` (${Number(thinking)} of them thinking)`}${cutOff ? ', cut off' : ''}, ` +
          `$${Number(usage.cost ?? 0).toFixed(5)}, ${(elapsed / 1000).toFixed(1)}s, effort=${effort ?? 'unset'}` +
          `${attempt > 1 ? ` (attempt ${attempt})` : ''}`,
      );
      return {
        text,
        model: res?.model ?? opts.model,
        usage: spent,
        ...(cutOff ? { cutOff } : {}),
        ...(opts.webSearch ? { citations: urlCitations(message), searchCount: searches } : {}),
      };
    }

    const reasoning = typeof message.reasoning === 'string' ? message.reasoning : '';
    const reasoningTokens = Number(thinking ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    diagnostic = [
      `finish_reason=${finishReason(choice?.finish_reason)}`,
      `reasoning=${reasoning.length} chars / ${reasoningTokens} tokens`,
      `completion_tokens=${completionTokens}`,
      `effort=${effort ?? 'unset'}`,
      providerError(res?.error ?? choice?.error),
    ]
      .filter(Boolean)
      .join(', ');
    // What an empty answer cost, too, so that the prices in the log add up to what was paid.
    const price = Number(usage.cost) > 0 ? `, $${Number(usage.cost).toFixed(5)}` : '';
    console.warn(`[llm] ${opts.model} returned an empty response (attempt ${attempt}/${attempts}): ${diagnostic}${price}`);
    // All the room went into thinking, or the answer broke off before its first letter.
    const full = cutOff !== undefined || (maxTokens !== null && completionTokens >= maxTokens * 0.9 && reasoningTokens >= completionTokens * 0.8);
    if (opts.oneTry && full) {
      cutOff ??= { maxTokens };
      break;
    }
    if (attempt === attempts) break;

    if (reasoningTokens > 0 && reasoningTokens >= completionTokens * 0.8) {
      // The budget went into thinking. Shrinking the effort fixes it; growing max_tokens
      // only costs more (measured: 8k → 16k tokens of reasoning and still no answer).
      if (effort !== 'low' && effort !== 'minimal') {
        effort = 'low';
        body.reasoning = { effort };
        console.warn('[llm] the whole budget went into reasoning; retrying with reasoning.effort=low');
      } else if (maxTokens !== null) {
        body.max_tokens = moreRoom(maxTokens, opts.modelMaxOutput);
        console.warn(`[llm] still cut off; retrying with max_tokens=${body.max_tokens}`);
      }
    } else if (cutOff && maxTokens !== null) {
      body.max_tokens = moreRoom(maxTokens, opts.modelMaxOutput);
      console.warn(`[llm] the answer was cut off; retrying with max_tokens=${body.max_tokens}`);
    }
    await sleep(1500 * attempt);
  }
  throw withPaidUsage(new LlmError(`Model ${opts.model} returned an empty response (${diagnostic}).`, undefined, cutOff, undefined, true), spent);
}

// ------------------------------------------------------------------ decisions (Jev)

export interface DecideOptions {
  model: string;
  state: unknown;
  questions: Record<string, unknown>;
  timeoutMs?: number;
}

export interface DecideResult {
  answers: Record<string, any>;
  usage: Usage;
  model: string;
}

/** OpenRouter exposes decision models on /api/alpha/decisions, not on /chat/completions. */
export function decisionsUrl(baseUrl = getConfig().llm.baseUrl): string {
  const base = baseUrl.replace(/\/$/, '');
  if (/\/api\/v1$/.test(base)) return base.replace(/\/api\/v1$/, '/api/alpha/decisions');
  return `${base}/alpha/decisions`;
}

export async function decide(opts: DecideOptions): Promise<DecideResult> {
  const cfg = getConfig();
  const res = await postJson(
    decisionsUrl(),
    { model: opts.model, state: opts.state, questions: opts.questions },
    opts.timeoutMs === undefined ? { ms: cfg.jev.requestTimeoutMs, setting: 'jev.requestTimeoutMs' } : { ms: opts.timeoutMs },
  );
  if (!res || typeof res.answers !== 'object' || res.answers === null) {
    throw new LlmError(`Decision model ${opts.model} returned no answers.`);
  }
  const usage = res.usage ?? {};
  return {
    answers: res.answers as Record<string, any>,
    model: res.model ?? opts.model,
    usage: {
      inputTokens: Number(usage.input_tokens ?? 0),
      outputTokens: Number(usage.output_tokens ?? 0),
      costUsd: Number(usage.cost ?? 0),
    },
  };
}

// ------------------------------------------------------------------ helpers

/**
 * A reply that is no JSON. The message is what is stored and shown; `detail` adds what Node says,
 * which quotes the model's text and is only for asking the model again.
 */
export class MalformedReply extends LlmError {
  readonly detail: string;
  constructor(nodeMessage: string) {
    super('Model reply contains malformed JSON');
    this.detail = `${this.message}: ${nodeMessage}`;
  }
}

/** Pull the first JSON object/array out of a model reply (handles code fences and prose). */
export function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    /* fall through to bracket scanning */
  }
  const start = cleaned.search(/[{[]/);
  if (start === -1) throw new LlmError('Model reply contains no JSON.');
  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        const slice = cleaned.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch (err) {
          throw new MalformedReply((err as Error).message);
        }
      }
    }
  }
  throw new LlmError('Model reply contains unterminated JSON.');
}

// ------------------------------------------------------------------ model catalogue

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number;
  /** The most tokens of one answer, where the list says it. */
  maxOutput?: number | null;
  promptPrice: number | null;
  completionPrice: number | null;
  description: string;
}

let modelCache: { at: number; chat: ModelInfo[]; decisions: ModelInfo[] } | null = null;

export async function listModels(force = false): Promise<{ chat: ModelInfo[]; decisions: ModelInfo[] }> {
  if (!force && modelCache && Date.now() - modelCache.at < 10 * 60_000) {
    return { chat: modelCache.chat, decisions: modelCache.decisions };
  }
  const cfg = getConfig();
  const fetchList = async (query: string): Promise<ModelInfo[]> => {
    const auth = { Authorization: `Bearer ${requireKey()}` };
    const unreadable = (why: string) => () => {
      throw new LlmError(`Could not list models: ${why}.`);
    };
    const url = `${cfg.llm.baseUrl.replace(/\/$/, '')}/models${query}`;
    assertSendable(url, auth);
    const res = await unlessStopped(() => fetch(url, { headers: auth })).catch(unreadable('OpenRouter couldn’t be reached'));
    if (!res.ok) throw new LlmError(`Could not list models (HTTP ${res.status}).`, res.status);
    const json = (await res.json().catch(unreadable('OpenRouter’s answer couldn’t be read'))) as { data?: any[] };
    return (json.data ?? []).map((m) => ({
      id: m.id as string,
      name: (m.name as string) ?? (m.id as string),
      contextLength: Number(m.context_length ?? 0),
      maxOutput: Number(m.top_provider?.max_completion_tokens) || null,
      promptPrice: m.pricing?.prompt != null ? Number(m.pricing.prompt) * 1_000_000 : null,
      completionPrice: m.pricing?.completion != null ? Number(m.pricing.completion) * 1_000_000 : null,
      description: String(m.description ?? '').slice(0, 240),
    }));
  };
  const [chatModels, decisionModels] = await Promise.all([
    fetchList(''),
    fetchList('?output_modalities=decisions').catch(() => [] as ModelInfo[]),
  ]);
  chatModels.sort((a, b) => a.name.localeCompare(b.name));
  modelCache = { at: Date.now(), chat: chatModels, decisions: decisionModels };
  return { chat: chatModels, decisions: decisionModels };
}

/** Verify a key works for both surfaces we depend on: chat completions and Jev decisions. */
export async function verifyKey(): Promise<{
  key: { label: string; usageUsd: number | null; limitUsd: number | null } | null;
  chat: { model: string; ok: boolean; latencyMs: number; error?: string };
  decisions: { model: string; ok: boolean; latencyMs: number; answer?: unknown; error?: string };
}> {
  const cfg = getConfig();
  const key = requireKey();

  let keyInfo: { label: string; usageUsd: number | null; limitUsd: number | null } | null = null;
  try {
    const res = await fetch(`${cfg.llm.baseUrl.replace(/\/$/, '')}/key`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (res.ok) {
      const json = (await res.json()) as any;
      const d = json?.data ?? {};
      keyInfo = {
        label: String(d.label ?? d.name ?? 'OpenRouter key'),
        usageUsd: typeof d.usage === 'number' ? d.usage : null,
        limitUsd: typeof d.limit === 'number' ? d.limit : typeof d.limit_remaining === 'number' ? d.limit_remaining : null,
      };
    }
  } catch {
    keyInfo = null;
  }

  const chatCheck = async () => {
    const started = Date.now();
    try {
      const r = await chat({
        model: cfg.llm.writerModel,
        user: 'Reply with the single word: ok',
        maxTokens: 16,
        temperature: 0,
        timeoutMs: 30000,
      });
      return { model: r.model, ok: true, latencyMs: Date.now() - started };
    } catch (err) {
      return { model: cfg.llm.writerModel, ok: false, latencyMs: Date.now() - started, error: (err as Error).message };
    }
  };

  const decisionCheck = async () => {
    const started = Date.now();
    try {
      const r = await decide({
        model: cfg.jev.model,
        state: { post: 'Telegram is testing a new paid feature for channel owners.' },
        questions: {
          is_tech_news: {
            type: 'noul',
            instructions: 'Is this post about technology news?',
            criteria: {
              true: 'The post reports something about technology or software.',
              false: 'The post is not about technology.',
            },
          },
        },
        timeoutMs: 30000,
      });
      return {
        model: r.model,
        ok: true,
        latencyMs: Date.now() - started,
        answer: r.answers.is_tech_news,
      };
    } catch (err) {
      return { model: cfg.jev.model, ok: false, latencyMs: Date.now() - started, error: (err as Error).message };
    }
  };

  const [c, d] = await Promise.all([chatCheck(), decisionCheck()]);
  return { key: keyInfo, chat: c, decisions: d };
}
