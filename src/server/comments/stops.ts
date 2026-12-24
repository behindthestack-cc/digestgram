// What stops a fetch, or only the reading of one post.

import { CommentsError, type CommentsFailure } from './port.js';

/** Why the job ends as failed, for the failures that no other post would get past. */
export const FATAL: Partial<Record<CommentsFailure, string>> = {
  login: 'Telegram is not connected any more: the login has ended. Connect it again in Setup, then fetch again. What was read stays.',
  flood: 'Telegram asked us to slow down for longer than telegram.floodWaitMaxSeconds allows. What was read stays. Try again later.',
  connection: 'Telegram gave no answer: the connection was lost, or Telegram has a fault. What was read stays. Try again later.',
};

export class Cancelled extends Error {}

/** Where a failure leaves a post; one that no other post would get past is thrown on. */
export function stateOfFailure(err: unknown): 'no_thread' | 'private' | 'channel_gone' | 'error' {
  if (!(err instanceof CommentsError) || FATAL[err.kind]) throw err;
  switch (err.kind) {
    case 'no_thread':
    case 'private':
      return err.kind;
    case 'channel_gone':
    case 'not_found':
      return 'channel_gone';
    default:
      return 'error';
  }
}
