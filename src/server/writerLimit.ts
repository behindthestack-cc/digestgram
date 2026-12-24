// The calls that get the room and the time of the writer (`llm.writerMaxTokens`, `llm.writerTimeoutMs`):
// the digest, the sample paragraph and the proofreading. The user can raise that limit, so an answer
// that stays cut off says how.
import type { z } from 'zod';
import { getConfig } from './config.js';
import { moreTime } from './failureWords.js';
import type { ChatOptions, NoAnswer } from './llm.js';
import { roomWithin, timeToFill, tooLongForSetting, type CutOff } from './outputLimit.js';
import { chatJson, UnusableAnswer, type ChatJsonOptions, type ChatJsonResult } from './structuredChat.js';
import { paidUsage, zeroUsage, type Usage } from './usage.js';

export interface WriterLimitOptions extends ChatJsonOptions {
  /** Whose answer it is, as the message begins: "The writer's". */
  who: string;
  /** What to add to the message, such as what isn't lost. */
  after?: string;
  /**
   * The room of an answer whose length has one of its own (#112), with the time that writing it
   * takes. Absent: `llm.writerMaxTokens` and `llm.writerTimeoutMs`.
   */
  maxTokens?: number;
}

/** `chatJson` with the writer's limits. Throws an UnusableAnswer when the answer stayed cut off, begun or empty. */
export async function chatJsonWithWriterLimit<S extends z.ZodType>(
  opts: Omit<ChatOptions, 'json' | 'maxTokens' | 'timeoutMs'>,
  schema: S,
  { who, after, maxTokens: ownRoom, ...options }: WriterLimitOptions,
): Promise<ChatJsonResult<z.output<S>>> {
  const { writerMaxTokens: setting, writerTimeoutMs } = getConfig().llm;
  const maxTokens = roomWithin(ownRoom ?? setting, opts.modelMaxOutput);
  const needed = ownRoom === undefined ? 0 : timeToFill(maxTokens);
  const timeoutMs = Math.max(writerTimeoutMs, needed);
  const unusable = (cutOff: CutOff, usage: Usage) => {
    const why = tooLongForSetting({ who, cutOff, setting, asked: maxTokens, modelMax: opts.modelMaxOutput, costUsd: usage.costUsd });
    return new UnusableAnswer(after ? `${why} ${after}` : why, usage);
  };
  const res = await chatJson({ ...opts, maxTokens, timeoutMs }, schema, options).catch((err: unknown) => {
    // The gateway asks again for empty answers itself, and gives up with an error.
    const { cutOff, noAnswer } = (err ?? {}) as { cutOff?: CutOff; noAnswer?: NoAnswer };
    // The gateway gets the time limit as a number: the setting is named here, on the same error.
    if (noAnswer === 'timed_out') (err as Error).message += moreTime('llm.writerTimeoutMs', needed > writerTimeoutMs ? needed : undefined);
    throw cutOff ? unusable(cutOff, paidUsage(err) ?? zeroUsage) : err;
  });
  if (!res.ok && res.cutOff) throw unusable(res.cutOff, res.usage);
  return res;
}
