// The snapshot of a merged collection: the time its parts cover. There was no walk, so nothing about one.

import { recorded, unknown, type CollectionSnapshot } from '../snapshot.js';
import { sinceOf } from '../db/mergedInfo.js';
import type { Node } from './read.js';

export function mergedSnapshot(walks: Node[]): CollectionSnapshot {
  const since = walks.map((w) => sinceOf(w.snapshot));
  const until = Math.max(...walks.map((w) => Math.floor(Date.parse(w.readAt) / 1000)));
  const from = since.every((s): s is number => s !== null) ? Math.min(...since) : null;
  const topic = { topicStatement: unknown, coverage: unknown, filterRules: unknown };
  return {
    version: 3,
    walkTopic: topic,
    seeds: unknown,
    window: {
      hours: from === null ? unknown : recorded(Math.round((until - from) / 3600)),
      sinceUnix: from === null ? unknown : recorded(from),
    },
    walk: { depth: unknown, postsPerChannel: unknown, maxSimilarPerChannel: unknown, maxChannelsTotal: unknown },
    joinCap: unknown,
    gate: { expandMinKeptPosts: unknown, expandMinChannelScore: unknown, gateSamplePosts: unknown },
    walkThresholds: { relevanceThreshold: unknown, minSignal: unknown },
  };
}
