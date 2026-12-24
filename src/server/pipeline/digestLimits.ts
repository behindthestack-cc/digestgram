// What a digest's length lets the writer read and write, from the one table (shared/digestLength.ts),
// the config and the limit of the writer's model.

import type { AppConfig } from '../config.js';
import { listModels } from '../llm.js';
import { roomWithin } from '../outputLimit.js';
import { DIGEST_LENGTHS, DIGEST_LENGTH_IDS, type DigestLength } from '../../shared/digestLength.js';

export const UNKNOWN_LENGTH = 'Choose a short, a medium or a long digest.';

/** A request's length: one of the three, or nothing, which takes the project's last one. */
export const isRequestedLength = (value: unknown): value is DigestLength | undefined =>
  value === undefined || (DIGEST_LENGTH_IDS as readonly unknown[]).includes(value);

/** `llm.writerMaxInputChars` is the budget of a medium digest; the other lengths take their share of it. */
export const inputBudget = (cfg: AppConfig, length: DigestLength): number =>
  Math.round(cfg.llm.writerMaxInputChars * DIGEST_LENGTHS[length].inputShare);

/** Whether a length has a room, and so a time, of its own, and not only those of the settings. */
export const hasOwnRoom = (length: DigestLength): boolean => DIGEST_LENGTHS[length].room !== null;

/**
 * `llm.writerMaxTokens` is the room of a short or medium digest. A long one takes the room of its
 * length, because with less it is cut off, or the setting where that is more. A model that writes
 * less gets asked for what it has.
 */
export const writerRoom = (cfg: AppConfig, length: DigestLength, modelMax?: number): number =>
  roomWithin(Math.max(cfg.llm.writerMaxTokens, DIGEST_LENGTHS[length].room ?? 0), modelMax);

const LIST_WAIT_MS = 5_000;

/** The most tokens a model writes, or undefined where the list of models doesn't say. */
export async function mostOutputOf(model: string): Promise<number | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const wait = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('no list of models')), LIST_WAIT_MS);
    });
    const { chat } = await Promise.race([listModels(), wait]);
    return chat.find((m) => m.id === model)?.maxOutput ?? undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
