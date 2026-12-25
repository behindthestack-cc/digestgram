// The origins of the posts a question reads (#162): attached to them, counted for its snapshot, and
// counted again of what was read for the request that writes.

import { sharedTimeOf } from '../combine/overview.js';
import { partsOf } from '../db/merged.js';
import { selectionRecord, selectionSnapshot } from '../db/selections.js';
import { hasIncompleteSide } from '../../shared/combine.js';
import { combinationOf } from '../../shared/madeFrom.js';
import type { OriginsView } from '../../shared/origin.js';
import type { FindingView } from '../../shared/questions.js';
import { originsOfSelection } from '../db/combined.js';
import { originRepeats } from '../db/originRepeats.js';
import { originsOfASelection } from '../db/origins.js';
import { readPostIds, selectionOfAnalysis, storedParts } from '../db/questions.js';
import { takenPosts } from '../db/takenOver.js';
import type { ReaderPost } from '../readers/split.js';
import type { Id } from '../../shared/types.js';
import type { OriginMaterial } from '../reconciler/origins.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { namesTold, type OriginsSnapshot } from '../snapshotOrigins.js';
import { ORIGIN_RECONCILER_WORDING } from '../reconciler/origins.js';
import { ORIGIN_READER_WORDING } from './originPrompt.js';
import { keptOf } from './estimateKept.js';
import { amongAsked } from './posts.js';
import { questionParts } from './task.js';

/** These posts, each with the names of its origins; unchanged where the selection has none. */
export function withOrigins(selectionId: Id, posts: ReaderPost[]): ReaderPost[] {
  if (!originsOfASelection(selectionId)) return posts;
  const of = originsOfSelection(selectionId, posts.map((p) => p.postId));
  return posts.map((p) => ({ ...p, origin: of.get(p.postId)?.names ?? [] }));
}

/** What the snapshot of a question records of these posts' origins; nothing where they have none. */
export function originsToRecord(selectionId: Id, posts: ReaderPost[], hidden: boolean): OriginsSnapshot | undefined {
  const origins = originsOfASelection(selectionId);
  if (!origins) return undefined;
  const asked = origins.names.map((name) => {
    const own = posts.filter((p) => p.origin?.includes(name));
    return { posts: own.length, channels: new Set(own.map((p) => p.channelTgId)).size, shared: own.filter((p) => p.origin!.length > 1).length };
  });
  return { ...origins, hidden, asked, wording: ORIGIN_READER_WORDING, reconcilerWording: ORIGIN_RECONCILER_WORDING };
}

/** The posts of an analysis that were read, every entry of them. A page asks while it runs, so the selection's posts are kept. */
export function postsRead(analysisId: Id, snapshot: QuestionSnapshot): ReaderPost[] {
  const posts = amongAsked(snapshot, keptOf(selectionOfAnalysis(analysisId)).posts);
  let ids = readPostIds(analysisId);
  if (!ids) {
    // What was taken over was read, and no part holds it.
    const taken = takenPosts(analysisId);
    const parts = questionParts(snapshot, posts.filter((p) => !taken.has(p.postId)));
    ids = new Set([
      ...taken.keys(),
      ...storedParts(analysisId).flatMap((stored, i) => stored.pieces.filter((p) => stored.state === 'read' || p.state === 'read').flatMap((p) => parts[i]!.slice(p.from, p.to).map((e) => e.postId))),
    ]);
  }
  return posts.filter((p) => ids.has(p.postId));
}

/** What the request that writes is told of origins where these posts were read; nothing where they have none. */
export function materialOf({ origins }: QuestionSnapshot, read: ReaderPost[]): OriginMaterial | undefined {
  if (!origins) return undefined;
  const names = namesTold(origins);
  if (names.length === 0) return {};
  const places = new Map(read.map((p) => [p.postId, (p.origin ?? []).map((n) => names.indexOf(n))]));
  return {
    told: {
      names,
      placesOf: (postId) => places.get(postId) ?? [],
      read: names.map((_, place) => {
        const own = read.filter((p) => places.get(p.postId)!.includes(place));
        return { posts: own.length, channels: new Set(own.map((p) => p.channelTgId)).size };
      }),
    },
  };
}

/** The same for a stored analysis. */
export const originMaterial = (analysisId: Id, snapshot: QuestionSnapshot): OriginMaterial | undefined =>
  materialOf(snapshot, namesTold(snapshot.origins).length > 0 ? postsRead(analysisId, snapshot) : []);

/** What makes the numbers of one origin smaller though nobody wrote less: a gap in it, or less time. */
function lackingOf(selectionId: Id, names: string[]): Pick<OriginsView, 'incomplete' | 'sharedTime' | 'uneven'> {
  const parts = partsOf(selectionRecord(selectionId)!.collectionId);
  const broken = parts.filter((p) => p.parentId === null && p.status === 'incomplete');
  const sides = combinationOf(selectionSnapshot(selectionId))?.sides;
  const incomplete = names.flatMap((name, place) => {
    const side = sides?.[place];
    const lacks = side
      ? side.incomplete || (side.madeBy.kind === 'combined' && hasIncompleteSide(side.madeBy.combination)) || broken.some((p) => p.sourceId === side.collection.id)
      : broken.some((p) => p.shortName === name);
    return lacks ? [place] : [];
  });
  // Two selections of one collection cover the same time, whatever its parts do.
  const ofOne = sides && sides[0].collection.id === sides[1].collection.id;
  return { ...(incomplete.length > 0 ? { incomplete } : {}), ...(parts.length > 0 && !ofOne ? sharedTimeOf(parts) : {}) };
}

/** What the analysis's page says of the origins of the posts it asked; `complete` spares counting what was read of one that is. */
export function originsView(analysisId: Id, snapshot: QuestionSnapshot, { complete, posts }: { complete: boolean; posts: number }): { origins?: OriginsView } {
  const { origins } = snapshot;
  if (!origins) return {};
  const selectionId = selectionOfAnalysis(analysisId);
  let read = origins.asked.map((a) => a.posts);
  if (!complete) {
    const done = postsRead(analysisId, snapshot);
    read = origins.names.map((name) => done.filter((p) => p.origin?.includes(name)).length);
  }
  const repeats = originRepeats(selectionId);
  const { of, names, hidden, asked } = origins;
  // Every post of a merged collection is of some part of it; of two sides, a post of both counts under each.
  const none = of === 'sides' ? posts - (asked[0]!.posts + asked[1]!.posts - asked[0]!.shared) : 0;
  return { origins: { of, names, hidden, asked, read, ...(none > 0 ? { none } : {}), ...lackingOf(selectionId, names), ...(repeats ? { repeats } : {}) } };
}

/** Each finding with the places of its post's origins. */
export function withFindingOrigins(analysisId: Id, snapshot: QuestionSnapshot, findings: FindingView[]): FindingView[] {
  const { origins } = snapshot;
  if (!origins) return findings;
  const of = originsOfSelection(selectionOfAnalysis(analysisId), findings.flatMap((f) => f.postId ?? []));
  return findings.map((f) => (f.postId === null ? f : { ...f, origins: (of.get(f.postId)?.names ?? []).map((n) => origins.names.indexOf(n)) }));
}

/** How a trial's draw of a combined selection is mixed (#162); undefined for every other selection. */
export function mixingOf(selectionId: Id): ((post: ReaderPost) => string | undefined) | undefined {
  return originsOfASelection(selectionId)?.of === 'sides' ? (post) => post.origin?.join('\n') : undefined;
}
