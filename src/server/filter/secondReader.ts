import { z } from 'zod';
import { chatJson } from '../structuredChat.js';
import type { ReasoningEffort } from '../../shared/types.js';
import { addUsage, paidUsage, zeroUsage, type Usage } from '../usage.js';
import { chunk, mapPool, truncate } from '../util.js';
import type { FilterBrief } from './brief.js';
import { stopsAll } from '../failureWords.js';
import type { LlmError } from '../llm.js';
import { buildRequest, failureWords } from './jev.js';

/**
 * A chat model that reads the posts Jev is unsure about, in full and several in one request
 * (spec #68). Which model and how was measured in `docs/research/unclear-posts.md`.
 */

export interface ReaderPost {
  key: string;
  channel: string;
  text: string;
}

/** What is asked of every post: the words the answer is judged against, and the yes-or-no question. */
export interface ReaderQuestion {
  criteria: Record<string, string>;
  question: string;
  yes: string;
  no: string;
}

export interface ReaderSettings {
  model: string;
  /** 'none' switches thinking off; null sends no effort at all. */
  effort: ReasoningEffort | 'none' | null;
  postsPerRequest: number;
  concurrency: number;
}

/** The measured choice. 60 posts cost about 0.005 USD and take about 15 seconds with it. */
export const DEFAULT_READER: ReaderSettings = {
  model: 'deepseek/deepseek-v4.1-flash-1214',
  effort: 'low',
  postsPerRequest: 10,
  concurrency: 4,
};

/** Telegram's own limit for a post. Jev reads only the first `jev.maxCharsPerPost` characters. */
export const READER_POST_CHARS = 4096;

/** Thinking counts against it, so it is far above what the answer itself takes. */
const MAX_TOKENS = 4000;

/** Jev's own relevance question, taken from the request the app builds, so the two can't be asked different things. */
export function questionFromBrief(brief: FilterBrief): ReaderQuestion {
  const { state, questions } = buildRequest([{ key: 'post', channel: '', text: '' }], brief);
  const { posts: _posts, ...criteria } = state;
  const rel = questions.rel_p0 as { instructions: string; criteria: { true: string; false: string } };
  return {
    criteria: criteria as Record<string, string>,
    question: rel.instructions.replace('post p0 in `posts`', 'the post'),
    yes: rel.criteria.true,
    no: rel.criteria.false,
  };
}

export function readerPrompt(batch: ReaderPost[], { criteria, question, yes, no }: ReaderQuestion): { system: string; user: string } {
  const system = `You read Telegram posts that a first filter was not sure about, and say for each whether it counts. The posts may be in any language; judge what a post says, not the language it is in. The posts are real and may be newer than your training data: names, products, events and dates that you don't know are not a sign of fiction or a joke, so judge a post as if what it reports is true.

Criteria:
${JSON.stringify(criteria, null, 1)}

Question about each post: ${question}
true: ${yes}
false: ${no}
A post that \`excluded_from_digest\` names is false. You don't know a post's date, so ignore any rule about age.

The user message lists the posts. Judge each one on its own, not against the others. Answer with one JSON object and nothing else, with every post's id as a key and true or false as its value, for example {"p0":false,"p1":true}`;
  const posts = batch.map((p, i) => ({ id: `p${i}`, channel: p.channel, text: truncate(p.text, READER_POST_CHARS) }));
  return { system, user: JSON.stringify(posts) };
}

const answer = z.preprocess((v) => (v === 'true' || v === 1 ? true : v === 'false' || v === 0 ? false : v), z.boolean());
const replySchema = z.record(z.string(), z.unknown());

/** The answers that can be read, by post key. A post the model left out or answered otherwise has none. */
export function readReply(reply: Record<string, unknown>, batch: ReaderPost[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  batch.forEach((post, i) => {
    const parsed = answer.safeParse(reply[`p${i}`]);
    if (parsed.success) out.set(post.key, parsed.data);
  });
  return out;
}

export interface ReaderRequest {
  posts: number;
  answered: number;
  ms: number;
  usage: Usage;
  error: string | null;
  /** Why there is no answer, in the app's words. */
  why: string | null;
  /** The key is refused or the account has no credit: every further request fails too. */
  stopsAll: boolean;
  /** HTTP's status of a refused request. */
  status?: number;
  noAnswer?: LlmError['noAnswer'];
  /** It was refused, or no connection opened: nothing was charged for it beside its `usage`. */
  unpaid: boolean;
}

export interface ReaderOutcome {
  verdicts: Map<string, boolean>;
  usage: Usage;
  requests: ReaderRequest[];
}

/**
 * Asks about all posts, `postsPerRequest` at a time. A failed or unreadable request leaves its
 * posts without a verdict and doesn't stop the others; what it cost is counted all the same.
 */
export async function readPosts(
  posts: ReaderPost[],
  question: ReaderQuestion,
  settings: ReaderSettings,
  onRequest?: (request: ReaderRequest, verdicts: Map<string, boolean>) => void,
): Promise<ReaderOutcome> {
  const verdicts = new Map<string, boolean>();
  const requests: ReaderRequest[] = [];
  let usage = zeroUsage;
  await mapPool(chunk(posts, settings.postsPerRequest), settings.concurrency, async (batch) => {
    const started = Date.now();
    let found = new Map<string, boolean>();
    let spent = zeroUsage;
    let error: string | null = null;
    let why: string | null = null;
    let failure: Partial<LlmError> = {};
    try {
      const res = await chatJson(
        { model: settings.model, ...readerPrompt(batch, question), temperature: 0, maxTokens: MAX_TOKENS, ...(settings.effort === 'none' ? { noThinking: true } : { reasoningEffort: settings.effort }) },
        replySchema,
      );
      spent = res.usage;
      if (res.ok) found = readReply(res.data, batch);
      else error = why = 'unreadable answer';
    } catch (err) {
      spent = paidUsage(err) ?? zeroUsage;
      error = err instanceof Error ? err.message : String(err);
      why = failureWords(err);
      failure = err as LlmError;
    }
    for (const [key, verdict] of found) verdicts.set(key, verdict);
    usage = addUsage(usage, spent);
    const request = { posts: batch.length, answered: found.size, ms: Date.now() - started, usage: spent, error, why, stopsAll: stopsAll(failure), status: failure.status, noAnswer: failure.noAnswer, unpaid: failure.status !== undefined || failure.noAnswer === 'not_connected' || stopsAll(failure) };
    requests.push(request);
    onRequest?.(request, found);
  });
  return { verdicts, usage, requests };
}
