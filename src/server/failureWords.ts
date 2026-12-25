// Why a model request failed, in words of the app. What an endpoint sends back may repeat the key or
// posts, so none of it is ever used here. Chat requests (llm.ts) and Jev's batches (pipeline/jev.ts)
// say the same things with these. Its own module, because the tests replace the gateway module.
//
// The messages are also shown inside a sentence or in parentheses: they have no full stop at the end,
// no parentheses, and those about a request without an answer (llm.ts) begin with a name.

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

/** A key that is refused or an account without credit fails every further request too. */
export const stopsAll = (status: unknown): boolean => status === 401 || status === 402;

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
