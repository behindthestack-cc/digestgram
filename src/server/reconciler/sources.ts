// How many say what a group of findings says, counted by code. Channels that post the same or nearly
// the same text are copies of one another, found the way the prefilter finds reposts. Where a forward
// came from isn't stored, so forwards are only counted.

import { hamming, normalizeText, simhash } from '../pipeline/prefilter.js';
import type { FindingGroup } from '../../shared/answers.js';

export interface Sourced {
  postId: number;
  channelId: string;
  /** The stored text of its post. */
  text: string;
  isForward: boolean;
}

/** The posts of the findings, each once, and for each the place of the first post that has its text. */
function postsByText(findings: Sourced[], nearDistance: number): { posts: Sourced[]; textOf: number[] } {
  const posts = [...new Map(findings.map((f) => [f.postId, f])).values()];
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

export function sourcesOf(findings: Sourced[], nearDistance: number): Pick<FindingGroup, 'channels' | 'copying' | 'texts' | 'forwards'> {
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

/** For each finding whose post has the text of an earlier post in another channel: the first finding of that post. */
export function sameTexts(findings: (Sourced & { number: number })[], nearDistance: number): Map<number, number> {
  const { posts, textOf } = postsByText(findings, nearDistance);
  const placeOf = new Map(posts.map((p, i) => [p.postId, i]));
  const firstOf = new Map<number, number>();
  for (const f of findings) if (!firstOf.has(f.postId)) firstOf.set(f.postId, f.number);
  return new Map(
    findings.flatMap((f): [number, number][] => {
      const first = posts[textOf[placeOf.get(f.postId)!]!]!;
      return first.channelId === f.channelId ? [] : [[f.number, firstOf.get(first.postId)!]];
    }),
  );
}
