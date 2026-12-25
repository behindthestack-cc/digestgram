// What a merge of collections holds: each post once, the channels and edges of all their walks, and
// the order in which the posts are stored. No database: what it needs is read before.

import { lowest, type Node, type PartPost, type Read } from './read.js';
import type { ChannelRecord } from '../../shared/types.js';

export interface MergedPost {
  /** The stored row of a part's collection whose reading counts. */
  sourcePostId: number;
  channel: string;
  msgId: number;
  version: Node;
  origins: Set<Node>;
  /** The texts that were read of it differ. */
  edited: boolean;
}

export interface Merged {
  /** In the order in which they are stored. */
  posts: MergedPost[];
  channels: ChannelRecord[];
  edges: { from: string; to: string }[];
}

/** Which of two walks was later; the same time is decided by the collection's number, always the same way. */
const later = (a: Node, b: Node): number => a.readAt.localeCompare(b.readAt) || a.sourceId.localeCompare(b.sourceId);

export const postKey = (post: { channel: string; msgId: number }): string => `${post.channel}:${post.msgId}`;

/** Which state of a channel counts where walks differ, the lowest first: it is read when any walk read it, and a reason is worth more than none. */
const RANK: Record<ChannelRecord['status'], number> = { expanded: 0, gated_out: 1, fetched: 2, failed: 3, skipped: 4, joined: 5, queued: 6 };

function mergeChannels(walks: Node[], posts: Map<string, number>): ChannelRecord[] {
  const found = new Map<string, ChannelRecord[]>();
  // The later reading comes last.
  const ordered = [...walks].sort(later);
  for (const node of ordered) {
    for (const c of node.walk!.channels) (found.get(c.tgId) ?? found.set(c.tgId, []).get(c.tgId)!).push(c);
  }
  // A username can move on to another channel; only the one that had it last keeps it, or the links of the other's posts would lead there.
  const holder = new Map<string, string>();
  for (const node of ordered) for (const c of node.walk!.channels) if (c.username) holder.set(c.username.toLowerCase(), c.tgId);
  return [...found.values()].map((all) => {
    const latest = <T>(of: (c: ChannelRecord) => T | null): T | null => all.map(of).filter((v) => v !== null && v !== '').at(-1) ?? null;
    const told = all.reduce((best, c) => (RANK[c.status] <= RANK[best.status] ? c : best));
    const username = latest((c) => c.username);
    const depth = Math.min(...all.map((c) => c.depth));
    const near = all.filter((c) => c.depth === depth).at(-1)!;
    return {
      tgId: told.tgId,
      username: username && holder.get(username.toLowerCase()) === told.tgId ? username : null,
      title: latest((c) => c.title) ?? told.tgId,
      about: latest((c) => c.about),
      participants: latest((c) => c.participants),
      depth,
      discoveredVia: near.discoveredVia,
      status: told.status,
      score: told.score,
      reason: told.reason,
      // What the walk counted for a channel is of one walk; a merged collection holds its posts only.
      stats: { postsFetched: posts.get(told.tgId) ?? 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
    };
  });
}

/**
 * The order in which the channels' posts are stored. The prefilter of a selection goes through the
 * channels in that order and drops a repost that it has seen before, so part after part would take
 * every shared text from the second side. So the channels of all parts stand by their place within
 * their part, the parts taken in turn in proportion to their size: (place + 0.5) divided by the number
 * of channels of the part. Where two stand at the same place, the parts take turns in who goes first,
 * so that mirrored sides of reposts each keep about half. A channel of several parts stands at its
 * first place; its posts come first as that part stored them.
 */
function inOrder(sources: Read[]): { channel: string; posts: Map<number, PartPost[]> }[] {
  const channels = new Map<string, { at: number; turn: number; first: number; byPart: Map<number, PartPost[]> }>();
  sources.forEach((source, part) => {
    const own = new Map<string, PartPost[]>();
    for (const post of source.posts) (own.get(post.channel) ?? own.set(post.channel, []).get(post.channel)!).push(post);
    [...own].forEach(([channel, posts], place) => {
      const at = (place + 0.5) / own.size;
      const turn = (((part - place) % sources.length) + sources.length) % sources.length;
      const known = channels.get(channel);
      if (!known) channels.set(channel, { at, turn, first: part, byPart: new Map([[part, posts]]) });
      else {
        known.byPart.set(part, posts);
        if (at < known.at || (at === known.at && turn < known.turn)) Object.assign(known, { at, turn, first: part });
      }
    });
  });
  return [...channels]
    .sort(([, a], [, b]) => a.at - b.at || a.turn - b.turn)
    .map(([channel, { first, byPart }]) => ({
      channel,
      posts: new Map([...byPart].sort(([a], [b]) => (a === first ? -1 : b === first ? 1 : a - b))),
    }));
}

export function mergeReads(sources: Read[]): Merged {
  const posts: MergedPost[] = [];
  const counts = new Map<string, number>();
  for (const { channel, posts: byPart } of inOrder(sources)) {
    const here = new Map<string, MergedPost & { text: string }>();
    for (const list of byPart.values()) {
      for (const post of list) {
        const key = postKey(post);
        const known = here.get(key);
        if (!known) {
          here.set(key, { sourcePostId: post.id, channel: post.channel, msgId: post.msgId, version: post.version, origins: new Set(post.origins), edited: post.edited, text: post.text });
          continue;
        }
        for (const origin of post.origins) known.origins.add(origin);
        known.edited ||= post.edited || known.text !== post.text;
        if (later(post.version, known.version) > 0) {
          known.sourcePostId = post.id;
          known.version = post.version;
          known.text = post.text;
        }
      }
    }
    counts.set(channel, here.size);
    posts.push(...here.values());
  }
  const walks = sources.flatMap((s) => lowest(s.node));
  const edges = new Map(walks.flatMap((w) => w.walk!.edges).map((e) => [`${e.from}>${e.to}`, e]));
  return { posts, channels: mergeChannels(walks, counts), edges: [...edges.values()] };
}
