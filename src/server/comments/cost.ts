// What judging comments costs: rough before a fetch, when nobody knows their texts yet, and from
// the requests themselves for comments that are stored.

import { getConfig } from '../config.js';
import { keptPosts } from '../db/comments.js';
import * as db from '../db.js';
import { costOfRequests, jevPrice, roughTokens } from '../selections/estimate.js';
import { textsOfCollection } from '../selections/kept.js';
import { sentText } from '../pipeline/jev.js';
import type { CommentChoice, JudgingCost } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { planned } from './choose.js';
import { judgingBlocker, requestsOfSet } from './judge.js';
import { commentRequests, COMMENTS_PER_REQUEST, QUESTION_CHARS_PER_REQUEST, QUESTIONS_PER_REQUEST } from './question.js';
import type { Asking } from '../db/commentAnswers.js';
import type { OwnQuestion } from '../../shared/commentQuestions.js';

/** The length a comment is taken to have, in characters. */
const TYPICAL_CHARS = 100;

/** The number of comments a fetch with this choice would read, post by post, in the order it serves them. */
function commentsPlanned(selectionId: Id, choice: CommentChoice): { postId: number; comments: number }[] {
  let remaining = choice.total;
  return planned(keptPosts(selectionId), choice).flatMap((p) => {
    if (p.state !== 'not_reached') return [];
    // A post without a number is taken to have as many as are asked for.
    const comments = Math.min(choice.perPost, p.number ?? choice.perPost, remaining);
    remaining -= comments;
    return comments > 0 ? [{ postId: p.postId, comments }] : [];
  });
}

/**
 * What judging what a fetch with this choice reads will cost: from the number of comments, a typical
 * length and the letters the posts are written in.
 */
export async function costOfFetch(selectionId: Id, choice: CommentChoice): Promise<JudgingCost> {
  const { maxCharsPerPost, maxCharsPerRequest, model } = getConfig().jev;
  const { collectionId } = db.selectionRecord(selectionId)!;
  const texts = textsOfCollection(collectionId);
  const posts = commentsPlanned(selectionId, choice).map((p) => ({ ...p, text: sentText(texts.get(p.postId)!.text, maxCharsPerPost) }));
  const sample = posts.map((p) => p.text).join('');
  const perChar = sample ? roughTokens(sample) / sample.length : roughTokens('a');

  const tokensOf = (request: { state: unknown; questions: unknown }) => roughTokens(JSON.stringify(request.state) + JSON.stringify(request.questions));
  const own: OwnQuestion[] = (choice.questions ?? []).map((q, i) => ({ ...q, id: `new${i}` }));
  const askedOf = (text: string) => [...(text.trim() ? ['stance', 'hostile'] : ['hostile']), ...own.map((q) => q.id)];
  let tokens = 0;
  let requests = 0;
  let questions = 0;
  let comments = 0;
  for (const { text, comments: ofPost } of posts) {
    // One request with one comment and one with two show what each comment and the rest of a request take.
    // The second one answers the first, as most comments answer another; its question says more then.
    const requestOf = (n: number) =>
      commentRequests(
          {
            postText: text,
            comments: Array.from({ length: n }, (_, i) => ({ msgId: i + 1, text: 'x', replyTo: i === 0 ? null : 1, sender: 'commenter' as const })),
            asked: new Map(Array.from({ length: n }, (_, i) => [i + 1, askedOf(text)] as const)),
            own,
          },
          // Never split here: what one comment more takes is the difference of the two.
          { maxCharsPerPost, maxCharsPerRequest: Infinity, maxQuestions: Infinity, maxQuestionChars: Infinity },
        )[0]!;
    const of = (n: number) => tokensOf(requestOf(n));
    const each = of(2) - of(1);
    const fixed = of(1) - each;
    // With questions of the user a request holds fewer comments, as commentRequests splits them.
    const questionChars = JSON.stringify(requestOf(2).questions).length - JSON.stringify(requestOf(1).questions).length;
    const byQuestions = own.length
      ? Math.min(Math.floor(QUESTIONS_PER_REQUEST / askedOf(text).length), Math.floor(QUESTION_CHARS_PER_REQUEST / questionChars))
      : Infinity;
    const perRequest = Math.max(1, Math.min(COMMENTS_PER_REQUEST, byQuestions, Math.floor((maxCharsPerRequest - text.length) / TYPICAL_CHARS)));
    const n = Math.ceil(ofPost / perRequest);
    requests += n;
    comments += ofPost;
    questions += ofPost * askedOf(text).length;
    tokens += n * fixed + ofPost * (each + TYPICAL_CHARS * perChar);
  }
  return priced(collectionId, model, { comments, requests }, tokens, questions);
}

/** What asking about the comments of a set that have no answer will cost. */
export async function costOfSet(setId: Id, collectionId: Id, asking?: Asking): Promise<JudgingCost> {
  const requests = requestsOfSet(setId, asking);
  const tokens = requests.reduce((n, r) => n + roughTokens(JSON.stringify(r.state) + JSON.stringify(r.questions)), 0);
  const comments = requests.reduce((n, r) => n + new Set([...r.index.values()].map((v) => v.msgId)).size, 0);
  const questions = requests.reduce((n, r) => n + r.index.size, 0);
  return priced(collectionId, getConfig().jev.model, { comments, requests: requests.length }, tokens, questions);
}

async function priced(
  collectionId: Id,
  model: string,
  counts: { comments: number; requests: number },
  tokens: number,
  questions: number,
): Promise<JudgingCost> {
  const blocked = judgingBlocker();
  // Without a key the price isn't to be had.
  const price = blocked || counts.requests === 0 ? null : await jevPrice(model);
  const costUsd = counts.requests === 0 ? 0 : costOfRequests(collectionId, tokens, questions, price);
  return { ...counts, costUsd, blocked };
}
