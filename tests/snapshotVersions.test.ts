import { describe, expect, it } from 'vitest';
import {
  collectionV1,
  parseCollectionSnapshot,
  parseSelectionSnapshot,
  recorded,
  selectionV1,
  unknown,
} from '../src/server/snapshot.js';

/** Stored snapshots of version 1 are read in the shape of version 2 (#82). Invented values. */

const topic = { topicStatement: recorded('Gardening'), coverage: recorded([]), filterRules: recorded([]) };
const known = recorded(1);

const selectionOfRelease040 = selectionV1.parse({
  version: 1,
  criteria: topic,
  thresholds: { relevanceThreshold: recorded(0.55), minSignal: unknown },
  prefilter: {
    ...Object.fromEntries(
      ['minTextLength', 'minViews', 'nearDuplicateThreshold', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits'].map(
        (k) => [k, known],
      ),
    ),
    dropForwards: recorded(false),
    dropLinkOnly: recorded(true),
    dropAdPatterns: recorded(true),
    adPatterns: recorded([]),
    languages: recorded([]),
    shingles: unknown,
    languageScripts: unknown,
  },
  jev: {
    enabled: recorded(true),
    model: recorded('typesafe/jev-1.14'),
    maxCharsPerPost: known,
    maxPostsPerRequest: known,
    maxCharsPerRequest: known,
    askKind: recorded(true),
  },
});

const collectionOfRelease040 = collectionV1.parse({
  version: 1,
  walkTopic: topic,
  seeds: unknown,
  window: { hours: known, sinceUnix: known },
  walk: { depth: known, postsPerChannel: known, maxSimilarPerChannel: known, maxChannelsTotal: known },
  joinCap: known,
  gate: { expandMinKeptPosts: known, expandMinChannelScore: known, gateSamplePosts: known },
});

describe('a snapshot of version 1', () => {
  it('of a selection reads as wording 1 that drops promotion and off_topic, both recorded', () => {
    expect(parseSelectionSnapshot(JSON.stringify(selectionOfRelease040))).toEqual({
      ...selectionOfRelease040,
      version: 2,
      wording: recorded(1),
      dropKinds: recorded(['promotion', 'off_topic']),
      startedFrom: recorded(null),
    });
  });

  it('of a collection reads with unknown thresholds of the walk', () => {
    expect(parseCollectionSnapshot(JSON.stringify(collectionOfRelease040))).toEqual({
      ...collectionOfRelease040,
      version: 2,
      walkThresholds: { relevanceThreshold: unknown, minSignal: unknown },
    });
  });

  it('is read the same way when it is read again from what was returned', () => {
    const read = parseSelectionSnapshot(JSON.stringify(selectionOfRelease040));
    expect(parseSelectionSnapshot(JSON.stringify(read))).toEqual(read);
  });

  it('is refused when it is no snapshot of any version', () => {
    expect(() => parseSelectionSnapshot(JSON.stringify({ ...selectionOfRelease040, version: 3 }))).toThrow();
    expect(() => parseSelectionSnapshot(JSON.stringify({ ...selectionOfRelease040, wording: recorded(1) }))).toThrow();
  });
});
