// Structured chat: ask a model for a JSON answer, extract, normalise, validate, and optionally
// repair. It is deliberately NOT part of llm.ts. The bubble fixture mocks the gateway module by
// spreading the actual module and replacing `chat`, and the settings tests replace the gateway
// module with only `chat` and `extractJson`. An operation defined inside llm.ts would call the
// gateway's own unmocked `chat` and would be missing from the second mock. Living here, it
// imports `chat` from './llm.js' and every mock reaches it. The settings tests' mock offers only
// `chat` and `extractJson`, so the module uses nothing else from the gateway at runtime (usage
// arithmetic comes from usage.ts, the output limit's from outputLimit.ts).
//
// Two things make it ask again, and they don't use each other up. An answer the gateway reports as
// cut off (`cutOff`; a mock without it means "not cut off") that can't be read as the schema wants
// is asked for once more with the same request and more room. A complete but wrong one gets the
// repair rounds.
import type { z } from 'zod';
import { chat, extractJson } from './llm.js';
import type { ChatOptions, Citation } from './llm.js';
import { moreRoom } from './outputLimit.js';
import { addUsage, withPaidUsage, zeroUsage, type Usage } from './usage.js';

export type ParseFailure =
  | { ok: false; kind: 'unparseable'; message: string }
  | { ok: false; kind: 'schema'; issues: z.ZodError['issues'] };

export type ParseResult<T> = { ok: true; data: T } | ParseFailure;

/** Extract, then normalise, then validate. Pure: never throws for a bad reply. */
export function parseJsonReply<S extends z.ZodType>(
  text: string,
  schema: S,
  normalize?: (value: unknown) => unknown,
): ParseResult<z.output<S>> {
  let value: unknown;
  try {
    value = extractJson(text);
    if (normalize) value = normalize(value);
  } catch (err) {
    return { ok: false, kind: 'unparseable', message: (err as Error).message };
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) return { ok: false, kind: 'schema', issues: parsed.error.issues };
  return { ok: true, data: parsed.data };
}

/**
 * The model answered, but not usably: the calls were paid for, so their usage travels with the
 * error. (A model that cannot be reached throws whatever `chat` throws instead; read the cost of
 * either with `paidUsage`.)
 */
export class UnusableAnswer extends Error {
  constructor(
    message: string,
    readonly usage: Usage,
  ) {
    super(message);
  }
}

/** One repair round: the whole request again, plus why the answer was rejected. */
export const repairFor = (user: string) => ({
  rounds: 1,
  prompt: (failure: ParseFailure) =>
    `${user}\n\nYour previous answer was rejected: ${
      failure.kind === 'schema' ? failure.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ') : failure.message
    }\nReturn corrected JSON only.`,
});

export interface ChatJsonOptions {
  normalize?: (value: unknown) => unknown;
  /** After a parse failure with rounds left, ask again with `prompt(failure)` as the user message. */
  repair?: { rounds: number; prompt: (failure: ParseFailure) => string };
}

export type ChatJsonResult<T> =
  | ({ ok: true; data: T; model: string; usage: Usage; repaired: boolean } & WebSearchInfo)
  | (ParseFailure & { model: string; usage: Usage; cutOff?: CutOff } & WebSearchInfo);

/** The last answer was cut off at this limit (null: the call had none), after asking with more room or not. */
export interface CutOff {
  maxTokens: number | null;
  askedAgain: boolean;
}

/**
 * Present only when the call used `webSearch`. `searchCount` is summed over all attempts, like
 * `usage`; `citations` are those of the returned answer.
 */
export interface WebSearchInfo {
  citations?: Citation[];
  searchCount?: number;
}

/**
 * Chat with a JSON response format and parse the answer. Parse failures are returned as values;
 * anything `chat` throws propagates as the same error at any attempt, carrying the usage of the
 * answers paid for before it.
 */
export async function chatJson<S extends z.ZodType>(
  opts: Omit<ChatOptions, 'json'>,
  schema: S,
  { normalize, repair }: ChatJsonOptions = {},
): Promise<ChatJsonResult<z.output<S>>> {
  const rounds = repair?.rounds ?? 0;
  let user = opts.user;
  let maxTokens = opts.maxTokens;
  let askedAgain = false;
  let repairs = 0;
  let usage = zeroUsage;
  let searches = 0;
  for (;;) {
    const request = { ...opts, user, json: true, ...(maxTokens === undefined ? {} : { maxTokens }) };
    const res = await chat(request).catch((err: unknown) => {
      throw withPaidUsage(err, usage);
    });
    usage = addUsage(usage, res.usage);
    searches += res.searchCount ?? 0;
    const search: WebSearchInfo = opts.webSearch
      ? { citations: res.citations ?? [], searchCount: searches }
      : {};
    const parsed = parseJsonReply(res.text, schema, normalize);
    if (parsed.ok) return { ok: true, data: parsed.data, model: res.model, usage, repaired: repairs > 0, ...search };
    if (res.cutOff) {
      const limit = res.cutOff.maxTokens;
      const more = moreRoom(limit);
      if (!askedAgain && more !== limit) {
        askedAgain = true;
        maxTokens = more;
        continue;
      }
      return { ...parsed, model: res.model, usage, cutOff: { maxTokens: limit, askedAgain }, ...search };
    }
    if (repairs >= rounds || !repair) return { ...parsed, model: res.model, usage, ...search };
    repairs++;
    user = repair.prompt(parsed);
  }
}
