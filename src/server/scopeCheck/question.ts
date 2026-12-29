// What a scope check asks Jev: one yes-or-no question for each post, and nothing else in the request.
// The requests of a walk or a selection (filter/jev.ts) don't change.

import { clamp, truncate } from '../util.js';
import type { ReaderQuestion } from '../filter/secondReader.js';
import { sentText, type JevInput, type JevSettings } from '../filter/jev.js';
import { UNCLEAR, type Column } from '../../shared/questions.js';
import { MAX_POST_QUESTION } from '../../shared/scopeCheck.js';

/**
 * The number of the wording of a check's request. Raise it with every change of the wording
 * (tests/scopeCheck.wording.test.ts notices one).
 */
export const SCOPE_WORDING = 1;

/**
 * The question for the posts, made by code from the analysis's question and what its columns ask for:
 * their descriptions and values, not their names, so that renaming a column changes nothing. Every
 * request holds it, so what very long columns ask for is cut.
 */
export function makePostQuestion(question: string, columns: Column[]): string {
  const extras = columns
    .map((c) => {
      const values = c.type === 'list' ? c.values.filter((v) => v !== UNCLEAR) : [];
      const description = c.description.trim();
      if (values.length === 0) return description;
      const list = `one of: ${values.join(', ')}`;
      return description ? `${description} (${list})` : list;
    })
    .filter(Boolean);
  const asked = `Would this post help to answer the question “${question.trim()}”?`;
  return extras.length > 0 ? truncate(`${asked} The answer should also note: ${extras.join('; ')}.`, MAX_POST_QUESTION) : asked;
}

const CRITERIA = {
  true: 'The post holds something that belongs in the answer to the question, also when it only answers a part of it.',
  false: 'The post only touches the subject of the question, or has nothing to do with it.',
};

export function buildCheckRequest(batch: JevInput[], postQuestion: string, cfg: Pick<JevSettings, 'maxCharsPerPost'>) {
  const keys = new Map<string, string>();
  const posts = batch.map((post, i) => {
    keys.set(`p${i}`, post.key);
    return { id: `p${i}`, channel: post.channel, text: sentText(post.text, cfg.maxCharsPerPost) };
  });
  const questions = Object.fromEntries(
    posts.map((p) => [
      `help_${p.id}`,
      {
        type: 'noul',
        instructions: `Answer \`post_question\` for post ${p.id} in \`posts\`. The post can be in any language.`,
        criteria: CRITERIA,
      },
    ]),
  );
  return { state: { post_question: postQuestion, posts }, questions, keys };
}

/** Jev's probability for each post of the request; null for one that Jev refused or left out. */
export function parseCheckAnswers(answers: Record<string, { type?: string; noul?: unknown } | undefined>, keys: Map<string, string>): Map<string, number | null> {
  return new Map(
    [...keys].map(([id, key]) => {
      const answer = answers[`help_${id}`];
      const noul = answer && answer.type !== 'refusal' && typeof answer.noul === 'number' ? clamp(answer.noul, 0, 1) : null;
      return [key, noul];
    }),
  );
}

/** The same question and words for the second model, which reads the posts in full (#147). */
export const readerQuestion = (postQuestion: string): ReaderQuestion => ({
  criteria: { post_question: postQuestion },
  question: 'Answer `post_question` for the post.',
  yes: CRITERIA.true,
  no: CRITERIA.false,
});
