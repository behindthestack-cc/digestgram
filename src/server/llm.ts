import { effectiveEffort, globalEffort } from './appSettings.js';
import { getConfig } from './config.js';
import { openRouterKey } from './secrets.js';
import { moreRoom, type CutOff } from './outputLimit.js';
import { addUsage, withPaidUsage, zeroUsage, type Usage } from './usage.js';
import type { LookupSource } from '../shared/planner.js';
import type { ReasoningEffort } from '../shared/types.js';

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Only when every answer was empty and the last one was cut off at the output limit. */
    readonly cutOff?: CutOff,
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

async function postJson(url: string, body: unknown, timeoutMs: number): Promise<any> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      if (res.ok) return parsed;

      const message = parsed?.error?.message ?? text.slice(0, 400) ?? `HTTP ${res.status}`;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === 3) {
        throw new LlmError(`OpenRouter ${res.status}: ${message}`, res.status);
      }
      lastError = new LlmError(`OpenRouter ${res.status}: ${message}`, res.status);
      await sleep(1200 * 2 ** attempt + Math.random() * 400);
    } catch (err) {
      if (err instanceof LlmError && err.status && err.status < 500 && err.status !== 429) throw err;
      lastError = err;
      if (attempt === 3) break;
      await sleep(1200 * 2 ** attempt + Math.random() * 400);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new LlmError('OpenRouter request failed');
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
  timeoutMs?: number;
  /** Overrides llm.reasoningEffort for this call. */
  reasoningEffort?: ReasoningEffort | null;
  /** Ask a model that may, to answer without thinking. It outranks `reasoningEffort`. */
  noThinking?: boolean;
  /** Let the model search the web (OpenRouter's `openrouter:web_search` server tool). */
  webSearch?: boolean;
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

/** Asks up to three times while the answer is empty. An error it throws carries what the attempts cost (`paidUsage`). */
export async function chat(opts: ChatOptions): Promise<ChatResult> {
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
  for (let attempt = 1; attempt <= 3; attempt++) {
    const started = Date.now();
    const res = await postJson(url, body, opts.timeoutMs ?? cfg.llm.requestTimeoutMs).catch((err: unknown) => {
      throw withPaidUsage(err, spent);
    });
    const elapsed = Date.now() - started;
    const choice = res?.choices?.[0];
    const message = choice?.message ?? {};
    const text = typeof message.content === 'string' ? message.content : '';
    const usage = res?.usage ?? {};
    spent = addUsage(spent, {
      inputTokens: Number(usage.prompt_tokens ?? 0),
      outputTokens: Number(usage.completion_tokens ?? 0),
      costUsd: Number(usage.cost ?? 0),
    });
    searches += Number(usage.server_tool_use_details?.web_search_requests ?? 0);
    const limit = typeof body.max_tokens === 'number' ? body.max_tokens : null;
    cutOff = choice?.finish_reason === 'length' ? { maxTokens: limit } : undefined;
    if (text.trim()) {
      const thinking = usage.completion_tokens_details?.reasoning_tokens;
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
    const reasoningTokens = Number(usage.completion_tokens_details?.reasoning_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    diagnostic = [
      `finish_reason=${choice?.finish_reason ?? 'none'}`,
      `reasoning=${reasoning.length} chars / ${reasoningTokens} tokens`,
      `completion_tokens=${completionTokens}`,
      `effort=${effort ?? 'unset'}`,
      res?.error?.message ? `provider error: ${res.error.message}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    console.warn(`[llm] ${opts.model} returned an empty response (attempt ${attempt}/3): ${diagnostic}`);
    if (attempt === 3) break;

    if (reasoningTokens > 0 && reasoningTokens >= completionTokens * 0.8) {
      // The budget went into thinking. Shrinking the effort fixes it; growing max_tokens
      // only costs more (measured: 8k → 16k tokens of reasoning and still no answer).
      if (effort !== 'low' && effort !== 'minimal') {
        effort = 'low';
        body.reasoning = { effort };
        console.warn('[llm] the whole budget went into reasoning; retrying with reasoning.effort=low');
      } else if (limit !== null) {
        body.max_tokens = moreRoom(limit);
        console.warn(`[llm] still cut off; retrying with max_tokens=${body.max_tokens}`);
      }
    } else if (cutOff && limit !== null) {
      body.max_tokens = moreRoom(limit);
      console.warn(`[llm] the answer was cut off; retrying with max_tokens=${body.max_tokens}`);
    }
    await sleep(1500 * attempt);
  }
  throw withPaidUsage(new LlmError(`Model ${opts.model} returned an empty response (${diagnostic}).`, undefined, cutOff), spent);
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
    opts.timeoutMs ?? cfg.jev.requestTimeoutMs,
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
          throw new LlmError(`Model reply contains malformed JSON: ${(err as Error).message}`);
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
    const res = await fetch(`${cfg.llm.baseUrl.replace(/\/$/, '')}/models${query}`, {
      headers: { Authorization: `Bearer ${requireKey()}` },
    });
    if (!res.ok) throw new LlmError(`Could not list models (HTTP ${res.status}).`, res.status);
    const json = (await res.json()) as { data?: any[] };
    return (json.data ?? []).map((m) => ({
      id: m.id as string,
      name: (m.name as string) ?? (m.id as string),
      contextLength: Number(m.context_length ?? 0),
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
