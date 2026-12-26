// Which posts a question reads: those the selection kept, or of them only the ones that a result cites
// (#113), that have the comments (#125), or both, each with its origins (#162); and of a stored analysis
// those that are left to its readers and those that were read. Nothing else puts this together: the
// price, the start, the pages, a refresh and the rebuilt requests all ask here. How the posts are then
// split into entries and parts is task.ts's.
//
// What the selection kept is kept in memory, from one pause in typing to the next and to the start. A
// finished selection never changes (ADR 0003), so it can be (#110). It is read in turns, so that the
// server answers others meanwhile (#170); what is kept is the promise, so that two who ask at once share
// the work.

import * as db from '../db.js';
import { setComments } from '../db/commentEntries.js';
import { originsOfSelection } from '../db/combined.js';
import { originsOfASelection } from '../db/origins.js';
import { readPostIds, selectionOfAnalysis, storedParts } from '../db/questions.js';
import { readablePosts, survivingPostIds } from '../db/selectionPosts.js';
import { takenPosts } from '../db/takenOver.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { atOnce, inTurns, slices, type Turns } from '../readers/turns.js';
import { Kept } from '../selections/kept.js';
import type { QuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { languageOfMost } from './postsLanguage.js';
import { shared } from './shared.js';
import { questionParts } from './task.js';

export interface KeptSelection {
  posts: ReaderPost[];
  /** The language most of them are written in, once it was asked for. */
  language?: string | null;
}

/** Two, for a person who goes back and forth between two selections; more would only hold memory. */
const selections = new Kept<Promise<KeptSelection>>(2);
const loaded = new WeakMap<Promise<KeptSelection>, KeptSelection>();
db.whenSelectionGoes((id) => selections.forget(id));

/** These posts, each with the names of its origins; unchanged where the selection has none. */
function withOrigins(selectionId: Id, posts: ReaderPost[]): ReaderPost[] {
  if (!originsOfASelection(selectionId)) return posts;
  const of = originsOfSelection(selectionId, posts.map((p) => p.postId));
  return posts.map((p) => ({ ...p, origin: of.get(p.postId)?.names ?? [] }));
}

function* loading(selectionId: Id): Turns<KeptSelection> {
  const ids = survivingPostIds(selectionId);
  yield;
  const posts = yield* slices(ids, (slice) => withOrigins(selectionId, readerPosts(readablePosts(slice))));
  return { posts };
}

/** While a selection is still being made, its posts change. Asked before they are read: it can be finished meanwhile. */
const unchanging = (selectionId: Id): boolean => db.selectionRecord(selectionId)?.status !== 'being_made';

export function keptPosts(selectionId: Id): Promise<KeptSelection> {
  const keep = unchanging(selectionId);
  return shared(
    selections,
    selectionId,
    () => {
      const made = inTurns(loading(selectionId));
      made.then(
        (kept) => loaded.set(made, kept),
        () => {},
      );
      return made;
    },
    keep,
  );
}

/** The same for a caller that can't wait: the kept ones once they are there, else read in one go. */
export function keptOf(selectionId: Id): KeptSelection {
  const coming = selections.get(selectionId, () => Promise.resolve(undefined as never), false);
  const ready = loaded.get(coming);
  if (ready) return ready;
  const kept = atOnce(loading(selectionId));
  if (unchanging(selectionId)) {
    const made = Promise.resolve(kept);
    loaded.set(made, kept);
    selections.forget(selectionId);
    selections.get(selectionId, () => made);
  }
  return kept;
}

/** The language most of the selection's posts are written in. */
export async function languageIn(kept: KeptSelection): Promise<string | null> {
  if (kept.language === undefined) kept.language = await inTurns(languageOfMost(kept.posts.map((p) => p.text)));
  return kept.language;
}

type Narrowing = Pick<QuestionSnapshot, 'only' | 'comments'>;

function among(ids: number[], posts: ReaderPost[]): ReaderPost[] {
  const of = new Set(ids);
  return posts.filter((p) => of.has(p.postId));
}

/** Of these posts, those the snapshot reads. */
export function amongAsked(snapshot: Narrowing, posts: ReaderPost[]): ReaderPost[] {
  return [snapshot.only?.posts, snapshot.comments?.only?.posts].reduce((left, ids) => (ids ? among(ids, left) : left), posts);
}

/** What a question that isn't recorded yet is narrowed to: the posts a result cites, and those with a comment of a set. */
interface Choice {
  only: { posts: number[] } | undefined;
  commentedIn: Id | null;
}

/** Of these posts, `offered` are those the choice of comments is made from, and `asked` those that are read: with that choice, the ones with a chosen comment with words. */
export function chosenPosts({ only, commentedIn }: Choice, posts: ReaderPost[]): { offered: ReaderPost[]; asked: ReaderPost[] } {
  const offered = only ? among(only.posts, posts) : posts;
  if (commentedIn === null) return { offered, asked: offered };
  const comments = setComments(commentedIn);
  return { offered, asked: offered.filter((p) => comments.get(p.postId)?.some((c) => !c.context && c.text.trim())) };
}

/** The posts of a selection that this snapshot reads, for a caller that can't wait. */
export const postsAsked = (snapshot: Narrowing, selectionId: Id): ReaderPost[] => amongAsked(snapshot, keptOf(selectionId).posts);

/** Of a stored analysis those its own readers are asked about: without the ones whose findings it took over (#161). */
export function postsForReaders(analysisId: Id, snapshot: Narrowing): ReaderPost[] {
  const taken = takenPosts(analysisId);
  return postsAsked(snapshot, selectionOfAnalysis(analysisId)).filter((p) => !taken.has(p.postId));
}

/** Of a stored analysis those that were read, every entry of them, by its readers or by those it took over from. */
export function postsRead(analysisId: Id, snapshot: QuestionSnapshot): ReaderPost[] {
  let ids = readPostIds(analysisId);
  if (!ids) {
    const parts = questionParts(snapshot, postsForReaders(analysisId, snapshot));
    ids = new Set([
      ...takenPosts(analysisId).keys(),
      ...storedParts(analysisId).flatMap((stored, i) => stored.pieces.filter((p) => stored.state === 'read' || p.state === 'read').flatMap((p) => parts[i]!.slice(p.from, p.to).map((e) => e.postId))),
    ]);
  }
  return postsAsked(snapshot, selectionOfAnalysis(analysisId)).filter((p) => ids.has(p.postId));
}
