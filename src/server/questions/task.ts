// A question as something readers can read: made from its snapshot, its posts and their stored comments
// alone, so that the requests of an analysis can be built again later, for the parts that are missing.

import { checkAnswer, type FindingRow } from './answer.js';
import { systemPrompt, userPrompt } from './prompt.js';
import { COMMENT_FIXED } from './commentPrompt.js';
import { beforeLastLine, withoutLastLine } from '../readers/beforeLastLine.js';
import { ORIGIN_COMMENTS_FIXED, ORIGIN_FIXED } from './originPrompt.js';
import { namesTold } from '../snapshotOrigins.js';
import { READER_MAX_TOKENS } from '../readers/limits.js';
import { readerRequest, type ReaderTask } from '../readers/read.js';
import { splitting, type ReaderPost } from '../readers/split.js';
import { entriesOf } from '../readers/entries.js';
import { setComments } from '../db/commentEntries.js';
import { withSides } from './sides.js';
import { atOnce, type Turns } from '../readers/turns.js';
import type { Asking } from '../reconciler/prompt.js';
import type { ReconcilerSettings } from '../reconciler/reconcile.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';

/** A snapshot of a question holds every value as recorded. */
export const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('The snapshot of this question lacks a value.');
  return value;
};

const withOriginRule = ({ origins, comments }: QuestionSnapshot, system: string): string =>
  namesTold(origins).length > 0 ? beforeLastLine(system, comments ? `${ORIGIN_FIXED} ${ORIGIN_COMMENTS_FIXED}` : ORIGIN_FIXED) : system;

export function questionTask(snapshot: QuestionSnapshot): ReaderTask<FindingRow> {
  const columns = must(valueOf(snapshot.columns));
  const asked = asking(snapshot);
  const system = systemPrompt(must(valueOf(snapshot.instructions)));
  return {
    model: must(valueOf(snapshot.models.reader)),
    temperature: must(valueOf(snapshot.temperature)),
    reasoningEffort: must(valueOf(snapshot.reasoningEffort)),
    system: withOriginRule(snapshot, snapshot.comments ? `${withoutLastLine(system)}\n${COMMENT_FIXED}` : system),
    user: (part) => userPrompt(asked, part),
    maxTokens: () => READER_MAX_TOKENS,
    check: (answer, part) => checkAnswer(answer, { columns, posts: part, ...(snapshot.comments ? { comments: true } : {}) }),
  };
}

function withoutOrigin(post: ReaderPost): ReaderPost {
  const rest = { ...post };
  delete rest.origin;
  return rest;
}

/** These posts as the readers get them: with comments, each in one entry or several (#125). */
export function entriesFor({ comments, limits, origins }: Pick<QuestionSnapshot, 'comments' | 'limits' | 'origins'>, all: ReaderPost[]): ReaderPost[] {
  // An origin goes to a model only where the snapshot says so.
  const posts = namesTold(origins).length > 0 ? all : all.map(withoutOrigin);
  if (!comments) return posts;
  const stored = setComments(comments.setId);
  const entries = entriesOf(posts, stored, {
    partChars: valueOf(limits.partChars)!,
    entryComments: comments.entryComments,
    entryCommentChars: comments.entryCommentChars,
  });
  return comments.sidesByPost ? withSides(entries, stored, comments.sidesByPost) : entries;
}

/** The parts that are read: of the posts, or with comments of their entries. */
export const questionParts = (snapshot: QuestionSnapshot, posts: ReaderPost[]): ReaderPost[][] => atOnce(partsInSteps(snapshot, posts));

export const partsInSteps = (snapshot: QuestionSnapshot, posts: ReaderPost[]): Turns<ReaderPost[][]> =>
  splitting(entriesFor(snapshot, posts), {
    partChars: must(valueOf(snapshot.limits.partChars)),
    partPosts: must(valueOf(snapshot.limits.partPosts)),
    ...(snapshot.comments ? { partComments: snapshot.comments.partComments } : {}),
  });

/** The first request of every part: what the stored analysis asked. */
export function requestsFor(snapshot: QuestionSnapshot, posts: ReaderPost[]): ReturnType<typeof readerRequest>[] {
  const task = questionTask(snapshot);
  return questionParts(snapshot, posts).map((part) => readerRequest(task, part));
}

export const asking = (snapshot: QuestionSnapshot): Asking => ({
  question: must(valueOf(snapshot.question)),
  language: must(valueOf(snapshot.language)),
  columns: must(valueOf(snapshot.columns)),
});

/** The reconciler's settings that the snapshot holds; how many ask at once comes from the config. */
export function reconcilerSettings(snapshot: QuestionSnapshot): Omit<ReconcilerSettings, 'concurrency'> {
  return {
    model: must(valueOf(snapshot.models.reconciler)),
    instructions: must(valueOf(snapshot.reconciler.instructions)),
    temperature: must(valueOf(snapshot.reconciler.temperature)),
    reasoningEffort: must(valueOf(snapshot.reconciler.reasoningEffort)),
    inputChars: must(valueOf(snapshot.reconciler.inputChars)),
    nearDistance: must(valueOf(snapshot.reconciler.nearDistance)),
  };
}
