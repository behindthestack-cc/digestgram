import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectionV1,
  parseAnalysisSnapshot,
  parseCollectionSnapshot,
  parseQuestionSnapshot,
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

/**
 * Stored snapshots stay as they were written, whatever version the database gets, so a change of a schema
 * must still read them. tests/fixtures/stored-snapshots.json has one of each kind and shape that
 * releases 0.6.0 to 0.8.0 stored, with invented data. Frozen: never change it to make a failure go away.
 * What 0.3.1 to 0.5.0 left is read by the tests of the recorded answers.
 */
describe('the snapshots that 0.6.0 to 0.8.0 stored', () => {
  type Stored = { version: number; kind?: string }[];
  const stored: Record<'collections' | 'selections' | 'analyses' | 'trials', Stored> = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'stored-snapshots.json'), 'utf8'),
  );
  const parseAnalysis = (json: string) => (JSON.parse(json).kind === 'question' ? parseQuestionSnapshot(json) : parseAnalysisSnapshot(json));

  it.each([
    ['collections', parseCollectionSnapshot, ['2']],
    ['selections', parseSelectionSnapshot, ['2', '3', '2']],
    ['analyses', parseAnalysis, ['3 digest', '3 question', '3 question', '4 question', '4 question']],
    ['trials', parseQuestionSnapshot, ['3 question', '4 question']],
  ] as const)('of %s are read as they are', (table, parse, versions) => {
    expect(stored[table].map((s) => [s.version, s.kind].filter(Boolean).join(' '))).toEqual(versions);
    for (const snapshot of stored[table]) expect(parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });
});
