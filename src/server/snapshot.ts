import { z } from 'zod';

/**
 * The snapshot of a collection and of a selection: what shaped it, kept so that it stays
 * explainable when the project and the config file change. One JSON document each, written
 * once and never changed. Nothing shows them yet.
 *
 * Every value says where it came from. The three kinds keep their value under different names,
 * so a reader has to look at `origin` before it can read anything, and cannot take a
 * reconstructed or unknown value for a recorded one:
 *
 * - `recorded`: the run used it. It wrote it down itself, or it is an old run whose project still
 *   has it and has not changed since.
 * - `reconstructed`: worked out afterwards, from what `from` says.
 * - `unknown`: nobody knows, and there is no value.
 *
 * The schemas are version 1. Once released they stay as they are: stored snapshots are never
 * changed, and the conversion of databases from before snapshots writes and checks this version
 * whatever comes later. Another shape is a version 2 beside it, and the readers below take both.
 */

function value<T extends z.ZodType>(of: T) {
  return z.discriminatedUnion('origin', [
    z.strictObject({ origin: z.literal('recorded'), recorded: of }),
    z.strictObject({ origin: z.literal('reconstructed'), reconstructed: of, from: z.string().min(1) }),
    z.strictObject({ origin: z.literal('unknown') }),
  ]);
}

export type Value<T> =
  | { origin: 'recorded'; recorded: T }
  | { origin: 'reconstructed'; reconstructed: T; from: string }
  | { origin: 'unknown' };

export const recorded = <T>(v: T): Value<T> => ({ origin: 'recorded', recorded: v });
export const reconstructed = <T>(v: T, from: string): Value<T> => ({ origin: 'reconstructed', reconstructed: v, from });
export const unknown: Value<never> = { origin: 'unknown' };

const text = value(z.string());
const texts = value(z.array(z.string()));
const number = value(z.number());
const flag = value(z.boolean());

/** The brief's topic statement, coverage and filter rules. Until a project sets the walk topic and the criteria apart, each is a copy of them. */
const topic = z.strictObject({ topicStatement: text, coverage: texts, filterRules: texts });

const seed = z.strictObject({
  tgId: z.string(),
  username: z.string().nullable(),
  title: z.string(),
  participants: z.number().nullable().default(null),
});

export const collectionV1 = z.strictObject({
  version: z.literal(1),
  walkTopic: topic,
  seeds: value(z.array(seed)),
  window: z.strictObject({ hours: number, sinceUnix: number }),
  walk: z.strictObject({ depth: number, postsPerChannel: number, maxSimilarPerChannel: number, maxChannelsTotal: number }),
  joinCap: number,
  gate: z.strictObject({ expandMinKeptPosts: number, expandMinChannelScore: number, gateSamplePosts: number }),
});

export const selectionV1 = z.strictObject({
  version: z.literal(1),
  criteria: topic,
  thresholds: z.strictObject({ relevanceThreshold: number, minSignal: number }),
  /** The settings from the config file, then the numbers and lists written into the code. */
  prefilter: z.strictObject({
    minTextLength: number,
    minViews: number,
    dropForwards: flag,
    dropLinkOnly: flag,
    dropAdPatterns: flag,
    adPatterns: texts,
    nearDuplicateThreshold: number,
    languages: texts,
    linkOnlyMinLetters: number,
    scriptMinLetters: number,
    scriptMinShare: number,
    simhashBits: number,
    shingles: value(z.array(z.strictObject({ minWords: z.number(), size: z.number() }))),
    languageScripts: value(z.record(z.string(), z.enum(['cyrillic', 'latin']))),
  }),
  jev: z.strictObject({
    enabled: flag,
    model: text,
    maxCharsPerPost: number,
    maxPostsPerRequest: number,
    maxCharsPerRequest: number,
    askKind: flag,
  }),
});

export type CollectionV1 = z.infer<typeof collectionV1>;
export type SelectionV1 = z.infer<typeof selectionV1>;

export type CollectionSnapshot = CollectionV1;
export type SelectionSnapshot = SelectionV1;

/** Throws when the document is not a snapshot. */
export const parseCollectionSnapshot = (json: string): CollectionSnapshot => collectionV1.parse(JSON.parse(json));
export const parseSelectionSnapshot = (json: string): SelectionSnapshot => selectionV1.parse(JSON.parse(json));
