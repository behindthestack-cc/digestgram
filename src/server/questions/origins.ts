// The origins of the posts a question reads (#162): attached to them, counted for its snapshot, and
// counted again of what was read for the request that writes.

import { mergedInfo } from '../combine/overview.js';
import { selectionRecord } from '../db/selections.js';
import type { OriginsView } from '../../shared/origin.js';
import type { FindingView } from '../../shared/questions.js';
import { originsOfSelection } from '../db/combined.js';
import { originRepeats } from '../db/originRepeats.js';
import { originsOfASelection } from '../db/origins.js';
import { readPostIds, selectionOfAnalysis, storedParts } from '../db/questions.js';
import type { ReaderPost } from '../readers/split.js';
import type { Id } from '../../shared/types.js';
import type { OriginMaterial } from '../reconciler/origins.js';
import type { QuestionSnapshot } from '../snapshot.js';
import type { OriginsSnapshot } from '../snapshotOrigins.js';
import { ORIGIN_RECONCILER_WORDING } from '../reconciler/origins.js';
import { ORIGIN_READER_WORDING } from './originPrompt.js';
import { postsAsked } from './posts.js';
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

/** The posts of an analysis that were read, every entry of them. */
function postsRead(analysisId: Id, snapshot: QuestionSnapshot, posts: ReaderPost[]): ReaderPost[] {
  let ids = readPostIds(analysisId);
  if (!ids) {
    const parts = questionParts(snapshot, posts);
    ids = new Set(
      storedParts(analysisId).flatMap((stored, i) => stored.pieces.filter((p) => stored.state === 'read' || p.state === 'read').flatMap((p) => parts[i]!.slice(p.from, p.to).map((e) => e.postId))),
    );
  }
  return posts.filter((p) => ids.has(p.postId));
}

/** What the request that writes is told of origins, with what was read of each. */
export function originMaterial(analysisId: Id, snapshot: QuestionSnapshot): OriginMaterial | undefined {
  const { origins } = snapshot;
  if (!origins) return undefined;
  if (origins.hidden) return {};
  const selectionId = selectionOfAnalysis(analysisId);
  const posts = postsAsked(snapshot, selectionId);
  const places = new Map(posts.map((p) => [p.postId, (p.origin ?? []).map((n) => origins.names.indexOf(n))]));
  const read = postsRead(analysisId, snapshot, posts);
  return {
    told: {
      names: origins.names,
      placesOf: (postId) => places.get(postId) ?? [],
      read: origins.names.map((_, place) => {
        const own = read.filter((p) => places.get(p.postId)!.includes(place));
        return { posts: own.length, channels: new Set(own.map((p) => p.channelTgId)).size };
      }),
    },
  };
}

/** What the analysis's page says of the origins; `complete` spares counting what was read of one that is. */
export function originsView(analysisId: Id, snapshot: QuestionSnapshot, complete: boolean): { origins?: OriginsView } {
  const { origins } = snapshot;
  if (!origins) return {};
  const selectionId = selectionOfAnalysis(analysisId);
  let read = origins.asked.map((a) => a.posts);
  if (!complete) {
    const posts = postsRead(analysisId, snapshot, postsAsked(snapshot, selectionId));
    read = origins.names.map((name) => posts.filter((p) => p.origin?.includes(name)).length);
  }
  const merged = mergedInfo(selectionRecord(selectionId)!.collectionId);
  const repeats = originRepeats(selectionId);
  const { of, names, hidden, asked } = origins;
  return { origins: { of, names, hidden, asked, read, ...(merged ? { sharedTime: merged.sharedTime, uneven: merged.uneven } : {}), ...(repeats ? { repeats } : {}) } };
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
