// Why a model request failed, in words of the app. What an endpoint sends back may repeat the key or
// posts, so none of it is ever used here. Chat requests (llm.ts) and Jev's batches (filter/jev.ts)
// say the same things with these. Its own module, because the tests replace the gateway module.
//
// The messages are also shown inside a sentence or in parentheses: they have no full stop at the end,
// no parentheses, and those about a request without an answer (llm.ts) begin with a name.

import type { ClaudeFailure, UsageLimit } from './models/claudeCode.js';
import { utcTime } from '../shared/snapshotWords.js';

/** What happened, and what to do about it, for a request the endpoint refused. `status` is HTTP's. */
function refusal(status: number, model?: string): { what: string; todo: string } {
  if (status === 401) return { what: 'OpenRouter refused the key', todo: 'check it on the Setup page' };
  // OpenRouter's 403: the key's spending limit is reached, or a content filter stopped the request.
  if (status === 403) {
    return { what: 'OpenRouter refused the key or the text', todo: 'check the key’s spending limit at openrouter.ai, and if there is room, choose another model or other posts' };
  }
  if (status === 402) return { what: 'the OpenRouter account has no credit', todo: 'add credit at openrouter.ai' };
  if (status === 408) return { what: 'the model took too long', todo: 'try again later, or choose a faster model in config.yaml' };
  if (status === 429) return { what: 'OpenRouter says there are too many requests', todo: 'wait a few minutes and try again' };
  if (status >= 500) return { what: 'OpenRouter or the model had a problem', todo: 'try again later' };
  if (status === 404 && model) {
    return { what: `OpenRouter found no model “${model}”`, todo: 'check the model’s name and llm.baseUrl in config.yaml' };
  }
  if (status === 400 || status === 413) {
    return { what: 'OpenRouter refused the request', todo: 'check the model’s name in config.yaml, and if it is right, choose fewer posts or a model that reads more text' };
  }
  return { what: 'OpenRouter refused the request', todo: 'check the model’s name and llm.baseUrl in config.yaml' };
}

/** A key that is refused or an account without credit fails every further request too, as does an error that says so itself. */
export function stopsAll(err: unknown): boolean {
  const { status, stopsAll: said } = (err ?? {}) as { status?: unknown; stopsAll?: unknown };
  return said === true || status === 401 || status === 402;
}

const WINDOWS: Record<string, string> = { seven_day: 'weekly', five_hour: '5-hour' };

/**
 * Why Claude Code gave no answer, for a failure that no time limit and no connection explains. `model` is what
 * the model is called.
 */
export function claudeRefusal(failure: ClaudeFailure, model: string, { status, limit }: { status?: number; limit?: UsageLimit }): string {
  const until = limit?.resetsAt === undefined ? '' : ` until ${utcTime(limit.resetsAt)}`;
  const words: Partial<Record<ClaudeFailure, string>> = {
    'not-installed': `Claude Code isn’t installed, so ${model} can’t be asked: see the Setup page`,
    'unknown-option': `Claude Code is too old to ask ${model}: update it, as the Setup page says`,
    'paid-login': `Claude Code is logged in with a login that costs dollars, so ${model} wasn’t asked: log in with your Claude subscription, as the Setup page says`,
    'not-logged-in': `Claude Code isn’t logged in, so ${model} can’t be asked: log in, as the Setup page says`,
    refused: `Claude Code’s login was refused when it asked ${model}: log in again, as the Setup page says`,
    'usage-limit': `Claude Code says your Claude subscription reached its ${WINDOWS[limit?.window ?? ''] ?? ''} usage limit, so ${model} can’t be asked${until}`.replace('  ', ' '),
    'unknown-model': `Claude Code found no model “${model}”: choose another one in Settings`,
    'too-many': `Claude Code says there are too many requests for ${model}: wait a few minutes and try again`,
    service: `Claude Code or ${model} had a problem, status ${status}: try again later`,
  };
  return words[failure] ?? `Claude Code got no answer from ${model}${status ? `, status ${status}` : ''}`;
}

/** A request that wasn't made because the usage stop is passed: `used` is the share of the week. */
export const stopWords = (model: string, used: number, percent: number, resetsAt: number): string =>
  `Digestgram stopped asking your Claude subscription, because ${Math.round(used * 100)}% of its weekly usage limit is used and the usage stop in Settings is at ${percent}%, so ${model} can’t be asked until ${utcTime(resetsAt)}`;

/**
 * A request that wasn't made because a limit was reached: of the plan, or one past which it charges dollars.
 * `atOnce` is how many requests of jobs can have been on their way.
 */
export function reachedWords(model: string, { window, resetsAt, paidExtra }: { window?: string; resetsAt: number; paidExtra?: boolean }, atOnce: number): string {
  if (paidExtra) {
    return `Your Claude subscription reached its usage limit and now charges extra usage in dollars, so Digestgram asks it nothing more and ${model} can’t be asked until ${utcTime(resetsAt)}; requests that were already on their way, at most ${atOnce}, may still be paid`;
  }
  return `${claudeRefusal('usage-limit', model, { limit: { window, resetsAt } })}; if you changed your plan, test the connection on the Setup page`;
}

/** The message of a refused chat request. */
export function refusedRequest(status: number, model?: string): string {
  const { what, todo } = refusal(status, model);
  return `${what[0]!.toUpperCase()}${what.slice(1)}, status ${status}: ${todo}`;
}

/** The short form, for a line about a part of a job: Jev's batches and the repeats in the console. */
export function whatHappened(status: number | undefined): string {
  if (status === undefined) return 'no usable answer came from OpenRouter';
  const { what } = refusal(status);
  return what === 'OpenRouter refused the request' ? `${what} (status ${status})` : what;
}

/** What a time limit's message ends with when a setting raises the limit; `above`, when only a value above that one does. */
export const moreTime = (setting: string, above?: number): string =>
  `; to give it more time, raise ${setting} in config.yaml${above === undefined ? '' : ` above ${above}`} and restart Digestgram`;
