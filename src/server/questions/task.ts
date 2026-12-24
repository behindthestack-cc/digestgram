// A question as something readers can read: made from its snapshot alone, so that the requests of an
// analysis can be built again later, for the parts that are missing.

import { checkAnswer, type FindingRow } from './answer.js';
import { readerMaxTokens, systemPrompt, userPrompt } from './prompt.js';
import { readerRequest, type ReaderTask } from '../readers/read.js';
import { splitParts, type ReaderPost } from '../readers/split.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { PostRecord } from '../../shared/types.js';

/** A snapshot of a question holds every value as recorded. */
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('The snapshot of this question lacks a value.');
  return value;
};

export function questionTask(snapshot: QuestionSnapshot): ReaderTask<FindingRow> {
  const columns = must(valueOf(snapshot.columns));
  const asking = { question: must(valueOf(snapshot.question)), language: must(valueOf(snapshot.language)), columns };
  return {
    model: must(valueOf(snapshot.models.reader)),
    temperature: must(valueOf(snapshot.temperature)),
    reasoningEffort: must(valueOf(snapshot.reasoningEffort)),
    system: systemPrompt(must(valueOf(snapshot.instructions))),
    user: (part) => userPrompt(asking, part),
    maxTokens: readerMaxTokens,
    check: (answer, part) => checkAnswer(answer, { columns, posts: part }),
  };
}

export const readerPosts = (posts: PostRecord[]): ReaderPost[] =>
  posts.map((p) => ({
    postId: p.id!,
    channelTgId: p.channelTgId,
    msgId: p.msgId,
    channel: p.channelTitle ?? p.channelTgId,
    date: p.date,
    text: p.text,
  }));

export const questionParts = (snapshot: QuestionSnapshot, posts: ReaderPost[]): ReaderPost[][] =>
  splitParts(posts, { partChars: must(valueOf(snapshot.limits.partChars)), partPosts: must(valueOf(snapshot.limits.partPosts)) });

/** The first request of every part, as `[system, user, model, maxTokens]`: what the stored analysis asked. */
export function requestsFor(snapshot: QuestionSnapshot, posts: ReaderPost[]): string[] {
  const task = questionTask(snapshot);
  return questionParts(snapshot, posts).map((part) => {
    const { system, user, model, maxTokens } = readerRequest(task, part);
    return JSON.stringify([system, user, model, maxTokens]);
  });
}
