// How many say what a group of findings says, counted by code. Channels that post the same or nearly
// the same text are copies of one another, found the way the prefilter finds reposts. Where a forward
// came from isn't stored, so forwards are only counted.

import { hamming, normalizeText, simhash } from '../pipeline/prefilter.js';
import type { FindingGroup } from '../../shared/answers.js';
import type { Side } from '../../shared/commentSide.js';
import type { CommentAuthor } from '../../shared/questions.js';

/** Of a finding of a comment (#125): the commenter is the collection's number, which no request gets. */
export interface EvidenceComment {
  msgId: number;
  by: CommentAuthor | null;
  commenter: number | null;
  /** Its side towards its post, by Jev. */
  side?: Side;
  /** The commenter's number within the post, as the reader had it: the only number of one a request gets. */
  voice?: number;
}

export interface Sourced {
  comment?: EvidenceComment;
  postId: number;
  channelId: string;
  /** The stored text of its post. */
  text: string;
  isForward: boolean;
}

/** The posts of the findings, each once, and for each the place of the first post that has its text. */
function postsByText(findings: Sourced[], nearDistance: number): { posts: Sourced[]; textOf: number[] } {
  const posts = [...new Map(findings.map((f) => [f.postId, f])).values()];
  // One post has its own text only, so there is nothing to compare.
  if (posts.length === 1) return { posts, textOf: [0] };
  const texts = posts.map((post) => normalizeText(post.text));
  const hashes = texts.map((text) => simhash(text));
  // Posts of one text as sets that are joined; the first post of a set stands for it.
  const parent = posts.map((_, i) => i);
  const rootOf = (i: number): number => (parent[i] === i ? i : (parent[i] = rootOf(parent[i]!)));
  for (let i = 0; i < posts.length; i++) {
    for (let j = 0; j < i; j++) {
      if (texts[i] !== texts[j] && hamming(hashes[i]!, hashes[j]!) > nearDistance) continue;
      const [a, b] = [rootOf(i), rootOf(j)];
      parent[Math.max(a, b)] = Math.min(a, b);
    }
  }
  return { posts, textOf: posts.map((_, i) => rootOf(i)) };
}

/** A group is of posts or of comments, never of both. No channel said what a comment says. */
export function sourcesOf(
  findings: Sourced[],
  nearDistance: number,
): Pick<FindingGroup, 'channels' | 'copying' | 'texts' | 'forwards' | 'by' | 'comments' | 'posts' | 'commenters'> {
  if (findings[0]?.comment) return commentSourcesOf(findings);
  const { posts, textOf } = postsByText(findings, nearDistance);
  const channelsOfText = new Map<number, Set<string>>();
  posts.forEach((post, i) => channelsOfText.set(textOf[i]!, (channelsOfText.get(textOf[i]!) ?? new Set()).add(post.channelId)));
  const shared = [...channelsOfText.values()].filter((channels) => channels.size > 1);
  return {
    channels: new Set(posts.map((p) => p.channelId)).size,
    copying: new Set(shared.flatMap((channels) => [...channels])).size,
    texts: channelsOfText.size,
    forwards: posts.filter((p) => p.isForward).length,
  };
}

/** How many commenters these comments are by: under one post only, over several it would follow people from post to post. */
export function commentersOf(findings: Sourced[]): { commenters?: number } {
  const own = findings.filter((f) => (f.comment!.by ?? 'commenter') === 'commenter').map((f) => f.comment!.commenter);
  // Of comments whose commenter isn't known nobody knows whether they are by one.
  if (own.length === 0 || own.includes(null) || new Set(findings.map((f) => f.postId)).size > 1) return {};
  return { commenters: new Set(own).size };
}

function commentSourcesOf(findings: Sourced[]) {
  const comments = new Set(findings.map((f) => `${f.postId}:${f.comment!.msgId}`)).size;
  const posts = new Set(findings.map((f) => f.postId)).size;
  const by = findings[0]!.comment!.by ?? 'commenter';
  return { channels: 0, copying: 0, texts: 0, forwards: 0, by, comments, posts, ...commentersOf(findings) };
}
