// Reading a selection in parts: one reader's request per part, each with its own output limit, asked
// again only where that can help. What to ask and how to check an answer is the caller's (`ReaderTask`),
// so that a question, a digest and a trial read alike (#104). It knows no run, page or database.

import { z } from 'zod';
import type { ChatOptions, LlmError } from '../llm.js';
import { tooLong } from '../outputLimit.js';
import { chatJson, repairFor } from '../structuredChat.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage, mapPool } from '../util.js';
import type { ReadingState } from '../../shared/reading.js';
import type { ReaderPost } from './split.js';

export interface ReaderTask<Row> {
  model: string;
  temperature: number;
  reasoningEffort: ChatOptions['reasoningEffort'];
  system: string;
  user(part: ReaderPost[]): string;
  maxTokens(part: ReaderPost[]): number;
  /** The rows of an answer about this part, or why its form can't be read. */
  check(answer: unknown, part: ReaderPost[]): Checked<Row> | Promise<Checked<Row>>;
}

type Checked<Row> = { ok: true; rows: Row[] } | { ok: false; reason: string };

export interface PartResult<Row> {
  /** The part's place among all parts, from 1. */
  number: number;
  state: ReadingState;
  rows: Row[];
  /** Why it failed or wasn't reached. */
  error: string | null;
  /** Its answer didn't fit, also with more room: asked again as it is, it wouldn't fit either. */
  cutOff?: boolean;
  /** The model is gone or won't take this request: asked again as it is, it is refused again. */
  refused?: boolean;
}

export interface ReadHooks<Row> {
  cancelled(): boolean;
  /** What the requests of a part cost as far as it is known, also those whose answer was no use. */
  charge(usage: Usage): void;
  /** A part got no answer, whose cost nobody knows, and is asked once more. */
  sentAgain(number: number, why: string): void;
  /** A part has ended. Parts that are never started get no call. */
  done(result: PartResult<Row>, part: ReaderPost[]): void;
}

/** The request for a part, as it is sent the first time. */
export const readerRequest = <Row>(task: ReaderTask<Row>, part: ReaderPost[]): Omit<ChatOptions, 'json'> => ({
  model: task.model,
  system: task.system,
  user: task.user(part),
  temperature: task.temperature,
  maxTokens: task.maxTokens(part),
  reasoningEffort: task.reasoningEffort,
});

/** A key that is refused or an account without credit fails every further request too. */
const stopsAll = (status: unknown): boolean => status === 401 || status === 402;

/** What OpenRouter says about one model or request. A model that is gone is a 404 or a 400. */
const refusesRequest = (status: unknown): boolean => [400, 403, 404, 413].includes(status as number);

async function readPart<Row>(task: ReaderTask<Row>, part: ReaderPost[], number: number, hooks: ReadHooks<Row>) {
  const request = readerRequest(task, part);
  const schema = z.unknown().transform(async (answer, ctx) => {
    const checked = await task.check(answer, part);
    if (checked.ok) return checked.rows;
    ctx.addIssue({ code: 'custom', message: checked.reason });
    return z.NEVER;
  });
  const failed = (error: string, why: { stop?: boolean; cutOff?: boolean; refused?: boolean } = {}) =>
    ({ state: 'failed' as const, rows: [] as Row[], error, stop: false, ...why });
  try {
    const res = await chatJson(request, schema, {
      repair: repairFor(request.user),
      resend: (why) => hooks.sentAgain(number, errorMessage(why)),
    });
    hooks.charge(res.usage);
    if (res.ok) return { state: 'read' as const, rows: res.data, error: null, stop: false };
    if (res.cutOff) return failed(tooLong(res.cutOff), { cutOff: true });
    const why = res.kind === 'schema' ? res.issues.map((i) => i.message).join('; ') : res.message.replace(/\.$/, '');
    return failed(`The reader’s answer couldn’t be read, also after asking again: ${why}.`);
  } catch (err) {
    const paid = paidUsage(err);
    if (paid) hooks.charge(paid);
    const { cutOff, status } = err as Partial<LlmError>;
    return failed(cutOff ? tooLong(cutOff) : errorMessage(err), { stop: stopsAll(status), cutOff: Boolean(cutOff), refused: refusesRequest(status) });
  }
}

/**
 * Reads the parts, at most `concurrency` at once. A cancel or a refused key stops the parts that
 * haven't started; `stopped` says why when it was the latter, and those parts are reported as not
 * reached with that reason. If `done` throws, no further part is started either, and it is thrown on.
 */
export async function readParts<Row>(
  parts: ReaderPost[][],
  task: ReaderTask<Row>,
  concurrency: number,
  hooks: ReadHooks<Row>,
): Promise<{ stopped: string | null }> {
  let stopped: string | null = null;
  let broken = false;
  await mapPool(parts, concurrency, async (part, i) => {
    if (broken || hooks.cancelled()) return;
    if (stopped !== null) return hooks.done({ number: i + 1, state: 'not_reached', rows: [], error: stopped }, part);
    const { stop, ...result } = await readPart(task, part, i + 1, hooks);
    if (stop) stopped = result.error;
    try {
      hooks.done({ number: i + 1, ...result }, part);
    } catch (err) {
      broken = true;
      throw err;
    }
  });
  return { stopped };
}
