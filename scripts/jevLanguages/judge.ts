import { z } from 'zod';
import { getConfig } from '../../src/server/config.js';
import { chat } from '../../src/server/llm.js';
import { chatJson, repairFor, UnusableAnswer } from '../../src/server/structuredChat.js';
import type { FilterBrief } from '../../src/server/pipeline/brief.js';
import { buildRequest } from '../../src/server/pipeline/jev.js';
import { truncate } from '../../src/server/util.js';
import type { ReasoningEffort } from '../../src/shared/types.js';
import { postLanguage } from './sample.js';

/** What the strong model of the Jev language measurement is asked: one post at a time, with Jev's own criteria. */

export type JudgedPost = { channel: string; text: string };

/** Telegram's own limit for a post. Jev sees only the first `jev.maxCharsPerPost` characters. */
const MAX_CHARS = 4096;

const verdictSchema = z.object({
  why: z.string().default(''),
  relevant: z.boolean(),
  excluded: z.boolean(),
  signal: z.coerce.number().min(0).max(3),
  kind: z.string(),
});
export type JudgeVerdict = z.infer<typeof verdictSchema>;

/** The criteria come out of the request the app builds for Jev, so the two models can't be asked different things. */
export function judgePrompt(post: JudgedPost, brief: FilterBrief): { system: string; user: string } {
  const { state, questions } = buildRequest([{ key: 'post', channel: '', text: '' }], brief);
  const { posts: _posts, ...criteria } = state;
  const system = `You judge one Telegram post for a digest. The post may be in any language; judge what it says, not the language it is in. You get the digest's criteria and three questions about the post, and the user message is the post. The post is real and may be newer than your training data: names, products, events and dates that you don't know are not a sign of fiction or a joke, so judge it as if what it reports is true.

Criteria:
${JSON.stringify(criteria, null, 1)}

Questions:
${JSON.stringify(questions, null, 1)}

Answer with one JSON object and nothing else, with these keys in this order:
"why": at most 15 English words: what the post says and how that relates to the topic
"relevant": true or false, the answer to rel_p0
"excluded": true when \`excluded_from_digest\` names this post, otherwise false. You don't know the post's date, so ignore any rule about age.
"signal": 0, 1, 2 or 3, the answer to sig_p0 (the position in its criteria, 0 = the first)
"kind": one key of kind_p0's criteria`;
  return { system, user: JSON.stringify({ id: 'p0', channel: post.channel, text: truncate(post.text, MAX_CHARS) }) };
}

export async function judgePost(
  post: JudgedPost,
  brief: FilterBrief,
  { model, effort }: { model: string; effort: ReasoningEffort | null },
): Promise<{ verdict: JudgeVerdict | null; costUsd: number }> {
  const { system, user } = judgePrompt(post, brief);
  const res = await chatJson({ model, system, user, temperature: 0, maxTokens: 2000, reasoningEffort: effort }, verdictSchema, { repair: repairFor(user) });
  return { verdict: res.ok ? res.data : null, costUsd: res.usage.costUsd };
}

/** A post in English, as far as Jev reads the original. */
export async function translatePost(text: string, model: string): Promise<{ text: string; costUsd: number }> {
  const res = await chat({
    model,
    system: 'Translate the Telegram post you get into English. Keep its meaning, tone, names, links and line breaks. Answer with the translation only.',
    user: truncate(text, getConfig().jev.maxCharsPerPost),
    temperature: 0,
    maxTokens: 2000,
    reasoningEffort: 'low',
  });
  return { text: res.text.trim(), costUsd: res.usage.costUsd };
}

export const briefLanguage = (brief: FilterBrief): string | null =>
  postLanguage([brief.topicStatement, ...brief.coverage, ...brief.filterRules].join('. '));

const briefSchema = z.object({ topicStatement: z.string().min(1), coverage: z.array(z.string()), filterRules: z.array(z.string()) });

/** The brief fields Jev reads, in another language. */
export async function translateBrief(brief: FilterBrief, language: string, model: string): Promise<{ brief: FilterBrief; costUsd: number }> {
  const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(language);
  const { topicStatement, coverage, filterRules } = brief;
  const user = `Translate every string in this JSON into ${name}. Keep the meaning exactly, keep names, keep the keys and the order and number of items. Answer with the JSON only.\n\n${JSON.stringify({ topicStatement, coverage, filterRules })}`;
  const res = await chatJson({ model, user, temperature: 0, maxTokens: 6000, reasoningEffort: 'low' }, briefSchema);
  if (!res.ok || res.data.coverage.length !== coverage.length || res.data.filterRules.length !== filterRules.length) {
    throw new UnusableAnswer(`The translation of the criteria into ${name} is not usable.`, res.usage);
  }
  return { brief: res.data, costUsd: res.usage.costUsd };
}
