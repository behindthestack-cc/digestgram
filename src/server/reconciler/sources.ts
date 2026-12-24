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

export function sourcesOf(findings: Sourced[], nearDistance: number): Pick<FindingGroup, 'channels' | 'copying' | 'texts' | 'forwards'> {
  const posts = [...new Map(findings.map((f) => [f.postId, f])).values()].map((post) => {
    const normalized = normalizeText(post.text);
    return { ...post, normalized, hash: simhash(normalized) };
  });
  // The posts of one text, as sets that are joined.
  const parent = posts.map((_, i) => i);
  const rootOf = (i: number): number => (parent[i] === i ? i : (parent[i] = rootOf(parent[i]!)));
  posts.forEach((one, i) => {
    for (let j = 0; j < i; j++) {
      const other = posts[j]!;
      if (one.normalized === other.normalized || hamming(one.hash, other.hash) <= nearDistance) parent[rootOf(i)] = rootOf(j);
    }
  });
  const channelsOfText = new Map<number, Set<string>>();
  posts.forEach((post, i) => {
    const root = rootOf(i);
    channelsOfText.set(root, (channelsOfText.get(root) ?? new Set()).add(post.channelId));
  });
  const shared = [...channelsOfText.values()].filter((channels) => channels.size > 1);
  return {
    channels: new Set(posts.map((p) => p.channelId)).size,
    copying: new Set(shared.flatMap((channels) => [...channels])).size,
    texts: channelsOfText.size,
    forwards: posts.filter((p) => p.isForward).length,
  };
}
