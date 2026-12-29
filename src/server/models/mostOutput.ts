// What the list of models says of the room a model has for its answer.

import { listModels } from '../llm.js';
import { heldAtStop } from '../stop.js';
import { onSubscription } from '../../shared/subscription.js';

const LIST_WAIT_MS = 5_000;

/** The most tokens a model writes, or undefined where the list of models doesn't say. */
export async function mostOutputOf(model: string): Promise<number | undefined> {
  // OpenRouter's list doesn't hold it.
  if (onSubscription(model)) return undefined;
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
    await heldAtStop(); // the wait for the list has its own time limit
  }
}
