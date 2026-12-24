// Reading a selection in parts: one reader's request per part, each with its own output limit. A part
// whose answer doesn't fit is halved and each half is asked, not the whole again with more room. What to
// ask and how to check an answer is the caller's (`ReaderTask`), so that a question, a digest and a
// trial read alike (#104). It knows no run, page or database.

import { z } from 'zod';
import { GivenUp, type ChatOptions, type LlmError, type Patience } from '../llm.js';
import { moreRoom, tooLong } from '../outputLimit.js';
import { chatJson, repairFor } from '../structuredChat.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage, mapPool } from '../util.js';
import type { ReadingState } from '../../shared/reading.js';
import { halfway, type ReaderPost } from './split.js';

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

/**
 * How often a part is halved in one go: 1, 2, 4 and 8 pieces, so at most 15 requests with the
 * usual room, whatever the part's posts are. A post that is alone by then and still doesn't fit is
 * asked once more with double the room. So answers that are cut off cost a part at most 15 requests
 * of the usual room and 8 of the double, and one post one of each. Each request can have a repair
 * round and be sent again once on top, as any reader's. A part that still doesn't fit fails, and what is
 * left can be read later, when it is halved further (questions/missing.ts).
 */
export const MOST_HALVINGS = 3;

/**
 * A reading that gets nowhere is given up: no further part is asked, and those that are left fail with
 * the reason, so that a question stays incomplete, a digest goes on with their first words and they can
 * be read later. Two things give up a reading: requests are refused as too many until one is given up,
 * with no other answered meanwhile; or this many parts have ended with answers that were cut off or
 * empty, and no request has given a usable one. The second is for a model that thinks to the limit
 * every time, which costs the bound of each part, for nothing. Before it is decided, the parts on their
 * way end while no other is begun: an empty answer comes in seconds, a usable one takes minutes. So at
 * most `concurrency + NEVER_FITS_PARTS - 1` parts are ever begun: with 8 at once, 10 parts of at most
 * 496,000 output tokens each, about 3 USD with the shipped reader, however many parts there are (80
 * parts would be about 24 USD). One usable answer anywhere and every part is asked.
 */
export const NEVER_FITS_PARTS = 3;

/** The reason of the second: what happened and what to do. */
export const neverFits = (model: string): string =>
  `No more was asked, because every answer of ${model} was cut off, empty or unreadable, so this would cost money and give nothing. ` +
  'Ask again with another reader model, or with a lower effort for readers (Settings → Reasoning effort).';

/** Posts `from` to `to` (excluded) of a part, as `readParts` was given it. */
export interface Span {
  from: number;
  to: number;
}

/** How much of an answer came before it broke off: never its text. */
export interface Came {
  chars: number;
  /** The findings or items it had begun. */
  begun: number;
}

/** What a run's log says, once, when its readers wait. */
export const TOO_MANY_REQUESTS =
  'The model’s endpoint answers that it gets too many requests; the readers wait and ask again. A lower llm.maxConcurrency helps if this goes on.';

export interface ReadHooks<Row> {
  cancelled(): boolean;
  /** What the requests of a part cost as far as it is known, also those whose answer was no use. */
  charge(usage: Usage): void;
  /** A part got no answer, whose cost nobody knows, and is asked once more. */
  sentAgain(number: number, why: string): void;
  /** The endpoint gets too many requests and the readers wait; told once, not for every part. */
  waiting?(): void;
  /** An answer didn't fit; `halved` says whether the posts it was about are asked in two halves now. */
  cutOff?(number: number, span: Span, came: Came, halved: boolean): void;
  /** The posts `from` to `to` of a part are asked as two halves from `at` on; told before either is. */
  halved?(number: number, span: Span, at: number): void;
  /**
   * One request about posts of a part has ended, with their rows. A part that was halved has one
   * call for each half that was asked. Halves that are never started get no call.
   */
  piece?(result: PartResult<Row>, posts: ReaderPost[], span: Span): void;
  /** A part has ended, halves and all, with the rows of all. Parts that are never started get no call. */
  done?(result: PartResult<Row>, part: ReaderPost[]): void;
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

/** How many rows the text of a broken answer had begun; every row starts with its post. */
const begunIn = (text: string): number => text.match(/"post"\s*:/g)?.length ?? 0;

/** A key that is refused or an account without credit fails every further request too. */
const stopsAll = (status: unknown): boolean => status === 401 || status === 402;

/** What OpenRouter says about one model or request. A model that is gone is a 404 or a 400. */
const refusesRequest = (status: unknown): boolean => [400, 403, 404, 413].includes(status as number);

/** What one request about some posts came to. */
interface Got<Row> {
  state: ReadingState;
  rows: Row[];
  error: string | null;
  /** No further request will be answered either. */
  stop: boolean;
  cutOff?: boolean;
  refused?: boolean;
  came?: Came;
  /** The answer was cut off or had no text. */
  useless?: boolean;
  /** The wait for an answer was ended: the posts were neither read nor refused. */
  givenUp?: boolean;
  /** The endpoint said to the last that it gets too many requests. */
  tooMany?: boolean;
}

async function readPart<Row>(task: ReaderTask<Row>, part: ReaderPost[], number: number, hooks: ReadHooks<Row>, patience: Patience, maxTokens?: number): Promise<Got<Row>> {
  const request = { ...readerRequest(task, part), ...(maxTokens ? { maxTokens } : {}) };
  const schema = z.unknown().transform(async (answer, ctx) => {
    const checked = await task.check(answer, part);
    if (checked.ok) return checked.rows;
    ctx.addIssue({ code: 'custom', message: checked.reason });
    return z.NEVER;
  });
  const failed = (error: string, why: Partial<Got<Row>> = {}) =>
    ({ state: 'failed', rows: [], error, stop: false, ...why }) satisfies Got<Row>;
  try {
    const res = await chatJson(request, schema, {
      repair: repairFor(request.user),
      resend: (why) => hooks.sentAgain(number, errorMessage(why)),
      oneTry: true,
      patience,
    });
    hooks.charge(res.usage);
    if (res.ok) return { state: 'read', rows: res.data, error: null, stop: false };
    if (res.cutOff) {
      const came = { chars: res.text?.length ?? 0, begun: begunIn(res.text ?? '') };
      return failed(tooLong(res.cutOff), { cutOff: true, came, useless: true });
    }
    const why = res.kind === 'schema' ? res.issues.map((i) => i.message).join('; ') : res.message.replace(/\.$/, '');
    return failed(`The reader’s answer couldn’t be read, also after asking again: ${why}.`);
  } catch (err) {
    const paid = paidUsage(err);
    if (paid) hooks.charge(paid);
    if (err instanceof GivenUp) return { state: 'not_reached', rows: [], error: null, stop: false, givenUp: true };
    const { cutOff, status, empty } = err as Partial<LlmError>;
    const came = cutOff ? { chars: 0, begun: 0 } : undefined;
    return failed(cutOff ? tooLong(cutOff) : errorMessage(err), {
      stop: stopsAll(status),
      cutOff: Boolean(cutOff),
      refused: refusesRequest(status),
      came,
      useless: Boolean(cutOff) || empty,
      tooMany: status === 429,
    });
  }
}

/**
 * Reads the parts, at most `concurrency` at once. A part whose answer is cut off is halved in the
 * same go, at most `MOST_HALVINGS` times. A cancel or a refused key stops the requests that haven't
 * started; `stopped` says why when it was the latter, and the parts that are left are reported as
 * not reached with that reason. A reading that gets nowhere (`NEVER_FITS_PARTS`) asks no further part,
 * and `gaveUp` says why. If `piece` or `done` throws, no further request is started either,
 * and it is thrown on.
 */
export async function readParts<Row>(
  parts: ReaderPost[][],
  task: ReaderTask<Row>,
  concurrency: number,
  hooks: ReadHooks<Row>,
): Promise<{ stopped: string | null; gaveUp?: string }> {
  let stopped: string | null = null;
  let usable = false;
  /** Parts that have ended after an answer that was cut off or empty. */
  let useless = 0;
  /** Parts that were begun and haven't ended. */
  let going = 0;
  let broken = false;
  let answered = 0;
  /** Why the reading was given up, and so why the parts that are left fail unasked. */
  let hopeless: string | null = null;
  const giveUp = (why: string) => void (hopeless ??= why);
  const seemsHopeless = () => useless >= NEVER_FITS_PARTS && !usable && hopeless === null && stopped === null && !broken && !hooks.cancelled();
  let waiting: (() => void)[] = [];
  const goOn = () => {
    const all = waiting;
    waiting = [];
    for (const go of all) go();
  };

  const counting: ReadHooks<Row> = {
    ...hooks,
    charge(usage) {
      answered++;
      hooks.charge(usage);
    },
  };

  const report = <T>(call: () => T): T => {
    try {
      return call();
    } catch (err) {
      broken = true;
      throw err;
    }
  };

  let told = false;
  const patience: Patience = {
    cancelled: () => broken || stopped !== null || hopeless !== null || hooks.cancelled(),
    waiting() {
      if (told) return;
      told = true;
      hooks.waiting?.();
    },
  };

  await mapPool(parts, concurrency, async (part, i) => {
    const number = i + 1;
    const results: PartResult<Row>[] = [];
    /** Whether a half was never started, so the part hasn't ended. */
    let left = false;
    let cutOrEmpty = false;

    while (going > 0 && seemsHopeless()) await new Promise<void>((go) => waiting.push(go));
    going++;

    const read = async (span: Span, halvings: number): Promise<void> => {
      if (broken || hooks.cancelled()) {
        left = true;
        return;
      }
      const posts = part.slice(span.from, span.to);
      const end = (result: PartResult<Row>) => {
        results.push(result);
        report(() => hooks.piece?.(result, posts, span));
      };
      /** Whether the reading has ended for everybody, and so for these posts too. */
      const over = (): boolean => {
        if (stopped !== null) end({ number, state: 'not_reached', rows: [], error: stopped });
        else if (hopeless !== null) end({ number, state: 'failed', rows: [], error: hopeless });
        else return false;
        return true;
      };
      if (over()) return;

      const answeredBefore = answered;
      let got = await readPart(task, posts, number, counting, patience);
      // One post can't be halved: it is asked once more, with twice the room.
      if (got.cutOff && got.came && posts.length === 1 && hopeless === null) {
        report(() => hooks.cutOff?.(number, span, got.came!, false));
        got = await readPart(task, posts, number, counting, patience, moreRoom(readerRequest(task, posts).maxTokens!));
      }
      if (got.givenUp) {
        // After a cancel the part is as if never started.
        if (!over()) left = true;
        return;
      }
      const { stop, came, givenUp: _, tooMany, useless: nothing, ...result } = got;
      if (stop) stopped = result.error;
      if (result.state === 'read') {
        usable = true;
        goOn();
      }
      if (nothing) cutOrEmpty = true;
      if (tooMany && answered === answeredBefore) giveUp(result.error!);
      if (result.cutOff && posts.length > 1 && halvings < MOST_HALVINGS && hopeless === null) {
        const at = halfway(part, span);
        report(() => {
          hooks.cutOff?.(number, span, came!, true);
          hooks.halved?.(number, span, at);
        });
        await read({ from: span.from, to: at }, halvings + 1);
        await read({ from: at, to: span.to }, halvings + 1);
        return;
      }
      if (result.cutOff) report(() => hooks.cutOff?.(number, span, came!, false));
      end({ number, ...result });
    };

    try {
      await read({ from: 0, to: part.length }, 0);
    } finally {
      going--;
      if (cutOrEmpty && !left) useless++;
      if (going === 0 && seemsHopeless()) giveUp(neverFits(task.model));
      goOn();
    }
    if (left || results.length === 0 || broken) return;
    const failure = results.find((r) => r.state === 'failed');
    const state = failure ? 'failed' : results.every((r) => r.state === 'read') ? 'read' : 'not_reached';
    const rest = failure ?? results.find((r) => r.state !== 'read') ?? results[0]!;
    report(() => hooks.done?.({ ...rest, state, rows: results.flatMap((r) => r.rows) }, part));
  });
  return { stopped, ...(hopeless === null ? {} : { gaveUp: hopeless }) };
}
