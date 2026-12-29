import { onSubscription } from '../shared/subscription.js';
import { z } from 'zod';
import { fromChanges } from './snapshotChanges.js';
import { originsAsked, type OriginsSnapshot } from './snapshotOrigins.js';
import { combinationSchema } from './snapshotCombined.js';

/**
 * The snapshot of a collection and of a selection: what shaped it, kept so that it stays
 * explainable when the project and the config file change. One JSON document each, written
 * once and never changed. The pages of a collection and a selection show them.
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
 * Version 1 is released and stays as it is: stored snapshots are never changed, and databases that
 * were converted from before snapshots, by releases up to 0.9.0, hold it. Version 2 stands beside
 * it. New runs write version 2, and the readers below give callers its shape, also for a stored
 * document of version 1.
 *
 * Until 0.5.0 is released, a later ticket that needs another field adds it to version 2 and makes
 * no version 3: put it into `selectionV2` or `collectionV2`, give it in the reader (`fromV1...`)
 * the value that every release before had (`recorded`, or `unknown` when nobody knows it), and
 * write it in `snapshotsOf` (pipeline/runPlan.ts). Once released, version 2 is frozen like
 * version 1.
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
/** The subscription takes no temperature, so a request to it was sent none. */
export const temperatureSent = (model: string, v: number): Value<number> => (onSubscription(model) ? { origin: 'unknown' } : recorded(v));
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

export const collectionV2 = collectionV1.extend({
  version: z.literal(2),
  /** The thresholds the walk judged its channels by. The selection has its own. */
  walkThresholds: z.strictObject({ relevanceThreshold: number, minSignal: number }),
});

/**
 * Version 3 of a collection's snapshot, release 0.9.0: only a merged collection (#159) has it. It
 * covers the time of its parts, and everything about a walk is unknown, because there was none.
 * **Open until 0.9.0 is released.**
 */
export const collectionV3 = collectionV2.extend({ version: z.literal(3) });

export const selectionV2 = selectionV1.extend({
  version: z.literal(2),
  /** The number of the wording of Jev's questions (JEV_WORDING in filter/jev.ts). */
  wording: number,
  /** The kinds of post that were dropped. */
  dropKinds: texts,
  /** The selection this one was made from; null for one that a walk made. */
  startedFrom: value(z.string().nullable()),
});

/**
 * The snapshot of a digest's analysis: what shaped the filter model's and the writer's requests,
 * read once when the digest was started (#89). Together with the collection's and the selection's
 * snapshot and the stored posts it rebuilds what the writer was asked. There is no version 1.
 *
 * Released with 0.5.0 and frozen. Digests write `digestV3` since 0.6.0.
 */
export const analysisV2 = z.strictObject({
  version: z.literal(2),
  projectName: text,
  /** The criteria the digest was written with: the selection's, or the project's where the selection's aren't known. */
  topicStatement: text,
  coverage: texts,
  filterRules: texts,
  /** Which of the three the project gave, because the selection's weren't known. */
  criteriaFromProject: texts,
  sections: texts,
  sourceNote: text,
  language: text,
  /** The effort sent with every model call; null sends none. */
  reasoningEffort: value(z.enum(['minimal', 'low', 'medium', 'high']).nullable()),
  /** When the digest's window began and ended, in unix seconds. */
  window: z.strictObject({ sinceUnix: number, untilUnix: number }),
  models: z.strictObject({
    writer: text,
    /** The filter model the config named; null when a stored digest says none was used. */
    filter: value(z.string().nullable()),
    /** The proofreading model; null when proofreading was off. */
    proofread: value(z.string().nullable()),
    jev: value(z.string().nullable()),
  }),
  proofreading: flag,
  /** The number of the texts and rules in the code that the models' requests are made of (DIGEST_WORDING in pipeline/digest.ts). */
  wording: number,
  /** The limits of the filter batches, the digest corpus and the writer's input. */
  limits: z.strictObject({
    filterStage: value(z.enum(['auto', 'always', 'never'])),
    autoSkipFilterMaxChars: number,
    filterInputCap: number,
    filterBatchPosts: number,
    filterPostChars: number,
    filterTemperature: number,
    writerMaxInputChars: number,
    postOverheadChars: number,
    mechanicalGistChars: number,
    maxItemsForWriter: number,
    writerPostChars: number,
    writerMaxChannels: number,
    writerMaxTokens: number,
    temperature: number,
    /** The section ids the writer is given when the project names no section. */
    sectionIds: texts,
  }),
});

export type AnalysisSnapshotV2 = z.infer<typeof analysisV2>;
/** The snapshot of a digest, as stored since 0.5.0 (version 2) and since #105 (version 3). */
export type AnalysisSnapshot = AnalysisSnapshotV2 | DigestSnapshot;

const column = z.strictObject({
  name: z.string(),
  description: z.string(),
  type: z.enum(['text', 'list']),
  /** The values of a fixed list, "unclear" among them; empty for free text. */
  values: z.array(z.string()),
});

/**
 * Version 3 of an analysis's snapshot, release 0.6.0. **Open until 0.6.0 is released**: a later
 * ticket of spec #67 adds its fields here and makes no version 4. With the stored posts of the
 * selection it rebuilds every request of the analysis: the splitting is a function of the posts and
 * `limits`, and the texts in the code are those of `wording`.
 */
export const analysisV3 = z.strictObject({
  version: z.literal(3),
  kind: z.literal('question'),
  question: text,
  /** Which prompt the question was asked from, and which wording of it (#111); absent when it was typed. */
  prompt: value(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      wording: z.number().nullable(),
      changedAt: z.string().nullable(),
      changed: z.boolean(),
    }),
  ).optional(),
  /** The editable part of the readers' instructions. */
  instructions: text,
  columns: value(z.array(column)),
  language: text,
  /** The readers' effort, sent with every call; null sends none. */
  reasoningEffort: value(z.enum(['minimal', 'low', 'medium', 'high']).nullable()),
  temperature: number,
  models: z.strictObject({ reader: text, reconciler: text }),
  limits: z.strictObject({ partChars: number, partPosts: number }),
  /** Only of a question on only the posts a result cites (#113): these posts and where the choice came from. */
  only: z
    .strictObject({
      madeFrom: z.strictObject({ kind: z.enum(['analysis', 'digest']), id: z.string(), name: z.string() }),
      posts: z.array(z.number()),
    })
    .optional(),
  /** The number of the wording of the readers' requests (READER_WORDING). */
  wording: number,
  /**
   * What shapes the reconciler's requests, as of the last time it was asked. `inputChars` is what one
   * request may hold, `maxTokens` what it may answer, `nearDistance` how different the hashes of two
   * posts may be that count as one text, `wording` RECONCILER_WORDING.
   */
  reconciler: z.strictObject({
    instructions: text,
    /** Whether the user chose the reconciler's model: writing again then keeps it (#107). */
    ownModel: flag,
    temperature: number,
    reasoningEffort: value(z.enum(['minimal', 'low', 'medium', 'high']).nullable()),
    inputChars: number,
    maxTokens: number,
    nearDistance: number,
    wording: number,
  }),
});

/**
 * Version 4 of an analysis's snapshot, of a question that reads comments too (#125): everything of
 * version 3, and which comment set it read and how. A question without comments goes on writing
 * version 3. The comments of the set and these limits rebuild its requests.
 */
export const analysisV4 = analysisV3.extend({
  version: z.literal(4),
  comments: z.strictObject({
    setId: z.string(),
    /** When the set was fetched, and how its comments were chosen. */
    fetchedAt: z.string(),
    way: z.enum(['spread', 'newest', 'most']),
    share: z.number().nullable(),
    posts: z.enum(['all', 'most', 'marked']),
    perPost: z.number(),
    total: z.number(),
    /**
     * Of the posts that are asked: the comments of the set with words, which are read, those without,
     * how many comments these posts have (`existOpen`: some number isn't known, so at least that many)
     * and how many posts have comments that are read.
     */
    read: z.number(),
    withoutWords: z.number(),
    exist: z.number(),
    existOpen: z.boolean(),
    postsWithComments: z.number(),
    /**
     * The side of every comment that is read towards its post, by the post's id: one letter for each, in
     * the order they were written (shared/commentSide.ts). Kept here, so that an analysis counts them
     * again although Jev is asked anew or the set is deleted. Absent before it was recorded.
     */
    sidesByPost: z.record(z.string(), z.string()).optional(),
    /**
     * Only of a question that reads just the posts with these comments: which posts, and of how many.
     * Absent where every post has some, so that the choice changes nothing.
     */
    only: z.strictObject({ posts: z.array(z.number()), of: z.number() }).optional(),
    /** The limits of the entries and of a part (readers/limits.ts). */
    entryComments: z.number(),
    entryCommentChars: z.number(),
    partComments: z.number(),
    /** COMMENT_READER_WORDING and COMMENT_RECONCILER_WORDING. */
    wording: z.number(),
    reconcilerWording: z.number(),
  }),
});

export type CommentsAsked = z.infer<typeof analysisV4>['comments'];

/**
 * Version 5 of an analysis's snapshot, of a question on posts that have an origin (#162): everything of
 * version 3, of version 4 where comments are read, and what was asked of the origins.
 */
export const analysisV5 = analysisV3.extend({
  version: z.literal(5),
  comments: analysisV4.shape.comments.optional(),
  origins: originsAsked,
});

/** The snapshot of a question, of version 3, 4 or 5. */
export type QuestionSnapshot = Omit<z.infer<typeof analysisV3>, 'version'> & { version: 3 | 4 | 5; comments?: CommentsAsked; origins?: OriginsSnapshot };

/**
 * Version 3 of the snapshot of a digest (#105): every selected post is read in parts, and the writer
 * gets posts in full and further ones as gists. The same release as `analysisV3`, so it is **open**
 * with it: a later ticket adds its fields to it and makes no version 4.
 */
export const digestV3 = z.strictObject({
  ...analysisV2.omit({ version: true, models: true, limits: true }).shape,
  version: z.literal(3),
  kind: z.literal('digest'),
  /** The editable part of the readers' instructions. */
  instructions: text,
  /** How long it was asked to be, and the writer's editable instructions as they were used (#112). */
  length: value(z.enum(['short', 'medium', 'long'])).optional(),
  writerInstructions: text.optional(),
  /** Whether those instructions were the project's own and not the app's. */
  ownInstructions: flag.optional(),
  /**
   * Every quote of the digest was checked against its post (#118). Absent means that none was, as in
   * every digest before 0.6.0.
   */
  quotesChecked: flag.optional(),
  /** The readers' effort; `reasoningEffort` is the writer's, and the proofreader's up to low. */
  readerReasoningEffort: value(z.enum(['minimal', 'low', 'medium', 'high']).nullable()),
  models: z.strictObject({
    writer: text,
    reader: text,
    /** The proofreading model; null when proofreading was off. */
    proofread: value(z.string().nullable()),
    jev: value(z.string().nullable()),
  }),
  limits: z.strictObject({
    partChars: number,
    partPosts: number,
    readerTemperature: number,
    writerMaxInputChars: number,
    /** The share of the budget for posts in full. */
    fullShare: number,
    gistChars: number,
    mechanicalGistChars: number,
    writerMaxChannels: number,
    writerMaxTokens: number,
    temperature: number,
    /** The section ids the writer is given when the project names no section. */
    sectionIds: texts,
  }),
});

export type DigestSnapshot = z.infer<typeof digestV3>;

/** Throws when the document is not a snapshot of a question. */
export function parseQuestionSnapshot(json: string): QuestionSnapshot {
  return anyQuestion.parse(JSON.parse(json));
}

const anyQuestion = z.discriminatedUnion('version', [analysisV3, analysisV4, analysisV5]);

const anyDigest = z.discriminatedUnion('version', [analysisV2, digestV3]);

/** Throws when the document is not a snapshot of a digest. */
export function parseAnalysisSnapshot(json: string): AnalysisSnapshot {
  return anyDigest.parse(JSON.parse(json));
}

const fromFindings = z.strictObject({
  selectionId: z.string(),
  analysisId: z.string(),
  question: z.string(),
  chosen: z.enum(['marked', 'filtered']),
  filter: z.string(),
  filterWords: z.string(),
  findings: z.number(),
  posts: z.number(),
  withoutPost: z.number(),
  excludedLeftOut: z.number(),
});

/**
 * Version 3 of a selection's snapshot, release 0.6.0: only a selection chosen from findings (#113)
 * writes it. **Open until 0.6.0 is released.** `startedFrom` says which analysis and which filter.
 */
export const selectionV3 = selectionV2.extend({
  version: z.literal(3),
  startedFrom: value(z.union([z.string(), fromFindings]).nullable()),
});

/**
 * Version 4 of a selection's snapshot, release 0.9.0: only a combined selection (#160) writes it.
 * `startedFrom` says what was combined and how (snapshotCombined.ts). **Open until 0.9.0 is released.**
 */
export const selectionV4 = selectionV3.extend({
  version: z.literal(4),
  startedFrom: value(z.union([z.string(), fromFindings, combinationSchema(value, fromFindings), fromChanges]).nullable()),
});
export type SelectionV4 = z.infer<typeof selectionV4>;

type CollectionV1 = z.infer<typeof collectionV1>;
type SelectionV1 = z.infer<typeof selectionV1>;
export type CollectionV2 = z.infer<typeof collectionV2>;
export type SelectionV2 = z.infer<typeof selectionV2>;

export type CollectionSnapshot = Omit<CollectionV2, 'version'> & { version: 2 | 3 };
export type SelectionV3 = z.infer<typeof selectionV3>;
/** A document of version 2 or later; a reader of version 1 gives the form of version 2. */
export type SelectionSnapshot = Omit<SelectionV2, 'version' | 'startedFrom'> & { version: 2 | 3 | 4; startedFrom: SelectionV4['startedFrom'] };

/**
 * A document of version 1 doesn't name the walk's thresholds. Up to 0.4.0 a run had one pair for
 * both, so they are those in the snapshot of the collection's first selection, when that knows
 * them. This reader sees only the collection, and so it says `unknown`.
 */
const fromV1Collection = (v1: CollectionV1): CollectionV2 => ({
  ...v1,
  version: 2,
  walkThresholds: { relevanceThreshold: unknown, minSignal: unknown },
});

/** No release before version 2 had another wording or dropped other kinds. */
const fromV1Selection = (v1: SelectionV1): SelectionV2 => ({
  ...v1,
  version: 2,
  wording: recorded(1),
  dropKinds: recorded(['promotion', 'off_topic']),
  startedFrom: recorded(null),
});

const anyCollection = z.discriminatedUnion('version', [collectionV1, collectionV2, collectionV3]);
const anySelection = z.discriminatedUnion('version', [selectionV1, selectionV2, selectionV3, selectionV4]);

/** Throws when the document is not a snapshot. */
export function parseCollectionSnapshot(json: string): CollectionSnapshot {
  const stored = anyCollection.parse(JSON.parse(json));
  return stored.version === 1 ? fromV1Collection(stored) : stored;
}

/** Throws when the document is not a snapshot. */
export function parseSelectionSnapshot(json: string): SelectionSnapshot {
  const stored = anySelection.parse(JSON.parse(json));
  return stored.version === 1 ? fromV1Selection(stored) : stored;
}
