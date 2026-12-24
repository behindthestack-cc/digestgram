/**
 * What the two models are asked, and how their answers are read. Jev gets the requests the app
 * builds (src/server/comments/question.ts). The strong model gets the same post, the same answered
 * comments, the same definitions and choices, a few comments at a time, and gives answers only.
 */
import { commentRequests, parseCommentAnswers, type CommentRequest, type RequestLimits, type ThreadComment } from '../../src/server/comments/question.js';
import { extractJson } from '../../src/server/llm.js';
import { STANCES } from '../../src/shared/commentNumbers.js';
import type { CommentQuestion } from '../../src/shared/comments.js';
import type { Sample, SampleComment } from './input.js';
import { keyOf } from './input.js';
import type { JevVerdictOfComment, JudgeVerdictOfComment } from './store.js';

export const JUDGE_PER_REQUEST = 10;
export const JUDGE_MAX_TOKENS = 3000;

export interface Request {
  post: number;
  request: CommentRequest;
  /** How many comments are asked about. */
  comments: number;
}

/** The comments that still lack an answer, and which. A comment without words is never asked, as in the app. */
export function openQuestions(sample: Sample, chosen: SampleComment[], have: Record<string, JevVerdictOfComment | JudgeVerdictOfComment>): Map<string, CommentQuestion[]> {
  const open = new Map<string, CommentQuestion[]>();
  for (const c of chosen) {
    if (!c.text) continue;
    const postText = sample.posts[c.post - 1]!.text;
    const all: CommentQuestion[] = postText.trim() ? ['stance', 'hostile'] : ['hostile'];
    const missing = all.filter((q) => have[keyOf(c)]?.[q] === undefined);
    if (missing.length) open.set(keyOf(c), missing);
  }
  return open;
}

/** The app's requests for the open questions; with `perRequest`, at most that many comments in each. */
export function requestsFor(sample: Sample, open: Map<string, CommentQuestion[]>, limits: RequestLimits, perRequest = Infinity): Request[] {
  return sample.posts.flatMap(({ post, text: postText }) => {
    const mine = sample.comments.filter((c) => c.post === post);
    const comments: ThreadComment[] = mine.map((c) => ({ msgId: c.n, text: c.text, replyTo: c.answers, sender: 'commenter' }));
    const asked = mine.filter((c) => open.has(keyOf(c))).sort((a, b) => a.n - b.n);
    const parts = perRequest === Infinity ? [asked] : Array.from({ length: Math.ceil(asked.length / perRequest) }, (_, i) => asked.slice(i * perRequest, (i + 1) * perRequest));
    return parts
      .filter((part) => part.length)
      .flatMap((part) => commentRequests({ postText, comments, asked: new Map(part.map((c) => [c.n, open.get(keyOf(c))!])) }, limits))
      .map((request) => ({ post, request, comments: new Set([...request.index.values()].map((v) => v.msgId)).size }));
  });
}

/**
 * The app's own questions, each said once: its choices once, and its instructions once for all the
 * comments they are the same for, with `<id>` for the comment. Every word comes out of the request.
 */
function questionsOf({ questions, index }: CommentRequest) {
  const asked = new Map<CommentQuestion, { criteria: unknown; instructions: Map<string, string[]> }>();
  for (const [name, { name: id, question }] of index) {
    const { instructions, criteria } = questions[name] as { instructions: string; criteria: unknown };
    const of = asked.get(question) ?? { criteria, instructions: new Map<string, string[]>() };
    const words = instructions.replace(new RegExp(`\\b([Cc]omment) ${id}\\b`, 'g'), '$1 <id>');
    of.instructions.set(words, [...(of.instructions.get(words) ?? []), id]);
    asked.set(question, of);
  }
  return Object.fromEntries(
    [...asked].map(([question, { criteria, instructions }]) => [question, { instructions: [...instructions].map(([words, ids]) => ({ for: ids, words })), criteria }]),
  );
}

export function judgePrompt(request: CommentRequest): { system: string; user: string } {
  const { about, ...texts } = request.state as { about: string };
  const asked = questionsOf(request);
  const fields = Object.keys(asked).map((q) => (q === 'stance' ? `"stance": ${STANCES.map((s) => `"${s}"`).join(' | ')}` : '"hostile": true | false'));
  const system = `You judge comments that people wrote under a post. ${about} The post and the comments may be in any language.

The user message holds \`post\`, the comments to judge in \`comments\`, and in \`context\` the comments they answer that are not judged here.

Answer these questions for each comment of \`comments\`. Each instruction is for the comments listed in its \`for\`, with <id> standing for the comment:
${JSON.stringify(asked, null, 1)}

Answer with one JSON object and nothing else, no reasons: a key for each comment's id, holding {${fields.join(', ')}}.`;
  return { system, user: JSON.stringify(texts) };
}

export interface Read<V> {
  verdicts: Map<number, V>;
  refused: number;
  /** An answer that isn't one of the choices. */
  outside: number;
  /** Comments with a question left without a usable answer. */
  missing: number;
}

export function readJev(answers: Record<string, unknown>, request: CommentRequest): Read<JevVerdictOfComment> {
  const out: Read<JevVerdictOfComment> = { verdicts: new Map(), refused: 0, outside: 0, missing: 0 };
  const without = new Set<number>();
  for (const { msgId, question, answer } of parseCommentAnswers(answers, request)) {
    if (!answer) {
      without.add(msgId);
      const name = [...request.index].find(([, v]) => v.msgId === msgId && v.question === question)![0];
      const given = answers[name] as { type?: unknown } | undefined;
      if (given?.type === 'refusal') out.refused++;
      else if (given) out.outside++;
      continue;
    }
    const verdict = out.verdicts.get(msgId) ?? {};
    if ('noul' in answer) verdict.hostile = answer.noul;
    else {
      verdict.stance = answer.choice;
      if (answer.confidence !== undefined) verdict.confidence = answer.confidence;
      if (answer.probabilities) verdict.probabilities = answer.probabilities;
    }
    out.verdicts.set(msgId, verdict);
  }
  out.missing = without.size;
  return out;
}

export function readJudge(text: string, request: CommentRequest): Read<JudgeVerdictOfComment> {
  const out: Read<JudgeVerdictOfComment> = { verdicts: new Map(), refused: 0, outside: 0, missing: 0 };
  let answers: Record<string, any> = {};
  try {
    const json = extractJson(text);
    if (json && typeof json === 'object') answers = json as Record<string, any>;
  } catch {
    // Unreadable: every comment of the request is without a verdict. What was said is not repeated.
  }
  const without = new Set<number>();
  for (const { msgId, name, question } of request.index.values()) {
    const given = Object.hasOwn(answers, name) ? answers[name]?.[question] : undefined;
    const usable = question === 'stance' ? STANCES.includes(given) : typeof given === 'boolean';
    if (!usable) {
      without.add(msgId);
      if (given !== undefined) out.outside++;
      continue;
    }
    const verdict = out.verdicts.get(msgId) ?? {};
    Object.assign(verdict, { [question]: given });
    out.verdicts.set(msgId, verdict);
  }
  out.missing = without.size;
  return out;
}
