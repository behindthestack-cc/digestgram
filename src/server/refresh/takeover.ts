// Which posts of an earlier analysis a new one needn't read: those that were really read, whose text
// is the same and which the new selection keeps.

import { getDb } from '../db.js';
import { storedParts } from '../db/questions.js';
import { originsOfSelection } from '../db/combined.js';
import { takenPosts, type TakenPost } from '../db/takenOver.js';
import { postsAsked } from '../questions/posts.js';
import { questionParts } from '../questions/task.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { ReaderPost } from '../readers/split.js';
import type { Id } from '../../shared/types.js';

export interface Takeover {
  posts: TakenPost[];
  /** Whether everything the old analysis read is taken, so that findings naming no post are too. */
  everything: boolean;
  /** Why nothing can be taken over; null when findings can be. */
  why: string | null;
}

const toldOrigins = ({ origins }: QuestionSnapshot): boolean => origins !== undefined && !origins.hidden;

/** What must be as it was for findings to be taken over, with the words for each. */
export const NAMES: [string, (s: QuestionSnapshot) => unknown][] = [
  ['the question', (s) => valueOf(s.question)],
  ['the columns', (s) => valueOf(s.columns)],
  ['the language', (s) => valueOf(s.language)],
  ['the readers’ instructions', (s) => valueOf(s.instructions)],
  ['the reader model', (s) => valueOf(s.models.reader)],
  ['the temperature', (s) => valueOf(s.temperature)],
  ['the effort', (s) => valueOf(s.reasoningEffort)],
  ['the app’s wording of the readers’ requests', (s) => valueOf(s.wording)],
  // Readers who were told nothing of origins read as if there were none (#162).
  ['what the readers are told of the origins', (s) => (toldOrigins(s) ? [s.origins!.names, s.origins!.wording] : null)],
];

/** The posts of an analysis that a reader of it read. */
function readBy(analysisId: Id, snapshot: QuestionSnapshot, selectionId: Id): Set<number> {
  const read = new Set<number>();
  const parts = storedParts(analysisId);
  const asked = postsAsked(snapshot, selectionId, analysisId);
  if (parts.every((p) => p.state === 'read') && parts.reduce((n, p) => n + p.posts, 0) === asked.length) {
    asked.forEach((p) => read.add(p.postId));
    return read;
  }
  const split = questionParts(snapshot, asked);
  if (split.length !== parts.length || parts.some((p, i) => p.posts !== split[i]!.length)) return read;
  parts.forEach((part, i) => {
    for (const piece of part.pieces) if (piece.state === 'read') split[i]!.slice(piece.from, piece.to).forEach((p) => read.add(p.postId));
  });
  return read;
}

const EVERYTHING = 'Every post is read again, because';

/**
 * What an analysis can take from an earlier one, `name`d for the page. `itsOwn` leaves out what that one
 * took over itself: another analysis of the same refresh has it from where this one gets it too.
 */
export function takeoverFrom(fromId: Id, snapshot: QuestionSnapshot, posts: ReaderPost[], name: string, itsOwn = false): Takeover {
  const none = (why: string): Takeover => ({ posts: [], everything: false, why: `${EVERYTHING} ${why}.` });
  const row = getDb().prepare('SELECT selection_id, snapshot, created_at FROM analyses WHERE id = ?').get(fromId) as Record<string, string> | undefined;
  if (!row) return none('the earlier analysis was deleted');
  const old = parseQuestionSnapshot(row.snapshot!);
  if (old.comments || snapshot.comments) return none('the comments that are read with them are new');
  const differs = NAMES.filter(([, of]) => JSON.stringify(of(old)) !== JSON.stringify(of(snapshot))).map(([what]) => what);
  if (differs.length) return none(`something isn’t as it was then: ${differs.join(', ')}`);

  const texts = getDb().prepare('SELECT id, channel_tg_id, msg_id, text FROM collection_posts WHERE id IN (SELECT value FROM json_each(?))');
  const byMessage = (ids: number[]) =>
    new Map((texts.all(JSON.stringify(ids)) as Record<string, unknown>[]).map((r) => [`${r.channel_tg_id}:${r.msg_id}`, { id: Number(r.id), text: r.text as string }]));
  const earlier = itsOwn ? new Map<number, never>() : takenPosts(fromId);
  const read = new Set([...earlier.keys(), ...readBy(fromId, old, row.selection_id!)]);
  const before = byMessage([...read]);
  const told = toldOrigins(snapshot);
  const originOf = told ? originsOfSelection(row.selection_id!, [...before.values()].map((p) => p.id)) : null;
  const originNow = new Map(posts.map((p) => [p.postId, p.origin]));
  let otherOrigin = 0;
  const taken: TakenPost[] = [];
  for (const [key, post] of byMessage(posts.map((p) => p.postId))) {
    const was = before.get(key);
    if (!was || was.text !== post.text) continue;
    if (originOf && JSON.stringify(originOf.get(was.id)?.names ?? []) !== JSON.stringify(originNow.get(post.id) ?? [])) {
      otherOrigin++;
      continue;
    }
    const from = earlier.get(was.id) ?? { fromAnalysisId: fromId, fromName: name, readAt: row.created_at! };
    taken.push({ ...from, postId: post.id, oldPostId: was.id });
  }
  if (taken.length === 0 && otherOrigin > 0) return none('the origins of the posts aren’t what they were then, and the readers are told them');
  return { posts: taken, everything: !itsOwn && taken.length === read.size, why: null };
}
