// Structured chat: ask a model for a JSON answer, extract, normalise, validate, and optionally
// repair. It is deliberately NOT part of llm.ts. The bubble fixture mocks the gateway module by
// spreading the actual module and replacing `chat`, and the settings tests replace the gateway
// module with only `chat` and `extractJson`. An operation defined inside llm.ts would call the
// gateway's own unmocked `chat` and would be missing from the second mock. Living here, it
// imports `chat` from './llm.js' and every mock reaches it. The settings tests' mock offers only
// `chat` and `extractJson`, so the module uses nothing else from the gateway at runtime (usage
// arithmetic comes from usage.ts, the output limit's from outputLimit.ts).
//
// Three things make it ask again, and they don't use each other up. An answer the gateway reports as
// cut off (`cutOff`; a mock without it means "not cut off") that can't be read as the schema wants
// is asked for once more with the same request and more room, unless the caller asks for less
// itself (`oneTry`), which then gets what came (`text`). A complete but wrong one gets the
// repair rounds. A request without an answer is sent once more if the caller wants that (`resend`).
import type { z } from 'zod';
import { chat, extractJson } from './llm.js';
import type { ChatOptions, ChatResult, Citation, LlmError, Patience } from './llm.js';
import { moreRoom, tooLong, type CutOff } from './outputLimit.js';
import { addUsage, paidUsage, withPaidUsage, zeroUsage, type Usage } from './usage.js';

export type ParseFailure =
  // `detail`: the message with what only the model is told (see MalformedReply in llm.ts).
  | { ok: false; kind: 'unparseable'; message: string; detail?: string }
  | { ok: false; kind: 'schema'; issues: z.ZodError['issues'] };

export type ParseResult<T> = { ok: true; data: T } | ParseFailure;

function extract(text: string, normalize: (value: unknown) => unknown = (value) => value): ParseResult<unknown> {
  try {
    return { ok: true, data: normalize(extractJson(text)) };
  } catch (err) {
    const { message, detail } = err as Error & { detail?: string };
    return { ok: false, kind: 'unparseable', message, ...(detail ? { detail } : {}) };
  }
}

const validated = <T>(parsed: z.ZodSafeParseResult<T>): ParseResult<T> =>
  parsed.success ? { ok: true, data: parsed.data } : { ok: false, kind: 'schema', issues: parsed.error.issues };

/** Extract, then normalise, then validate. Pure: never throws for a bad reply. */
export function parseJsonReply<S extends z.ZodType>(
  text: string,
  schema: S,
  normalize?: (value: unknown) => unknown,
): ParseResult<z.output<S>> {
  const json = extract(text, normalize);
  return json.ok ? validated(schema.safeParse(json.data)) : json;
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
      failure.kind === 'schema' ? failure.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ') : failure.detail ?? failure.message
    }\nReturn corrected JSON only.`,
});

export interface ChatJsonOptions {
  normalize?: (value: unknown) => unknown;
  /** After a parse failure with rounds left, ask again with `prompt(failure)` as the user message. */
  repair?: { rounds: number; prompt: (failure: ParseFailure) => string };
  /**
   * Send a request once more that got no answer though it may have been paid: its time limit was
   * over or the connection broke. Told why, before it is sent. Without this the error is thrown.
   */
  resend?: (why: Error) => void;
  /**
   * The caller handles a cut-off answer itself (by asking for less): neither this nor the gateway
   * asks for it again with more room.
   */
  oneTry?: boolean;
  /** Passed to the gateway: waits out an endpoint that gets too many requests. */
  patience?: Patience;
}

/** Whether it may help to send the request again. Where no connection opened, the gateway has tried already. */
const mayAnswerNextTime = (err: unknown): err is LlmError => {
  const { noAnswer } = (err ?? {}) as Partial<LlmError>;
  return noAnswer !== undefined && noAnswer !== 'not_connected';
};

export type ChatJsonResult<T> =
  | ({ ok: true; data: T; model: string; usage: Usage; repaired: boolean } & WebSearchInfo)
  // `cutOff`: the answer stayed cut off, with the limit of the last one.
  | (ParseFailure & { model: string; usage: Usage; cutOff?: CutOff; text?: string } & WebSearchInfo);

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
  { normalize, repair, resend, oneTry, patience }: ChatJsonOptions = {},
): Promise<ChatJsonResult<z.output<S>>> {
  const rounds = repair?.rounds ?? 0;
  let request: ChatOptions = { ...opts, json: true, ...(oneTry ? { oneTry } : {}) };
  let gaveMoreRoom = false;
  let resent = false;
  let repairs = 0;
  let usage = zeroUsage;
  let searches = 0;
  for (;;) {
    let res: ChatResult;
    try {
      res = await (patience ? chat(request, patience) : chat(request));
    } catch (err) {
      if (!resend || resent || !mayAnswerNextTime(err)) throw withPaidUsage(err, usage);
      resent = true;
      usage = addUsage(usage, paidUsage(err) ?? zeroUsage);
      resend(err);
      continue;
    }
    usage = addUsage(usage, res.usage);
    searches += res.searchCount ?? 0;
    const search: WebSearchInfo = opts.webSearch
      ? { citations: res.citations ?? [], searchCount: searches }
      : {};
    const json = extract(res.text, normalize);
    // A schema may check for long, and lets others in meanwhile (readers/read.ts).
    const parsed: ParseResult<z.output<S>> = json.ok ? validated(await schema.safeParseAsync(json.data)) : json;
    if (parsed.ok) return { ok: true, data: parsed.data, model: res.model, usage, repaired: repairs > 0, ...search };
    if (res.cutOff) {
      const maxTokens = moreRoom(res.cutOff.maxTokens, opts.modelMaxOutput);
      if (oneTry || gaveMoreRoom || maxTokens === res.cutOff.maxTokens) {
        return { ok: false, kind: 'unparseable', message: tooLong(res.cutOff), model: res.model, usage, cutOff: res.cutOff, text: res.text, ...search };
      }
      gaveMoreRoom = true;
      request = { ...request, maxTokens };
      continue;
    }
    if (repairs >= rounds || !repair) return { ...parsed, model: res.model, usage, ...search };
    repairs++;
    request = { ...request, user: repair.prompt(parsed) };
  }
}
