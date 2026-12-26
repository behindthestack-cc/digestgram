// The prefilter over a stored collection, as the walk ran it: channel by channel in the order of
// reading, with one memory of duplicates. Between two previews of the same collection it keeps the
// posts, what it worked out about their texts, what each advert pattern matched and the last results.

import vm from 'node:vm';
import * as db from '../db.js';
import { Kept } from './kept.js';
import { PREFILTER_CODE_RULES } from '../../shared/sameText.js';
import { Prefilter, type PostFacts, type PrefilterRules, type PrefilterVerdict } from '../pipeline/prefilter.js';
import type { SelectionSnapshot } from '../snapshot.js';
import { compileAdPattern, patternError } from '../../shared/adPatterns.js';
import type { PrefilterSettings } from '../../shared/prefilterSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';

/**
 * How long one advert pattern may take over all posts of a collection, in milliseconds. A pattern that
 * backtracks without end is stopped by then; the server answers nothing else meanwhile, and the
 * pattern isn't tried again.
 */
const PATTERN_TIME_LIMIT = 2000;

/** An advert pattern that took longer than the limit. */
export class SlowPattern extends Error {
  constructor(readonly pattern: string) {
    super(`The pattern takes too long on these posts.`);
  }
}

type Post = db.ReadPost & { hasMedia: boolean; links: string[]; at: number };

interface Index {
  posts: Post[];
  channels: Post[][];
  /** What was worked out about each text, by the shingles that its hash is made of. */
  facts: Map<string, WeakMap<object, PostFacts>>;
  /** Which posts each pattern matched. A pattern that is being typed leaves one entry per pause. */
  matches: Kept<Uint8Array | 'too slow'>;
  results: Kept<Map<number, PrefilterVerdict>>;
}

const indexes = new Kept<Index>(2);
db.whenCollectionGoes((id) => indexes.forget(id));

/** The posts of each channel, the channels in the order in which they were read. */
function byChannel(posts: Post[]): Post[][] {
  const channels = new Map<string, Post[]>();
  for (const post of posts) {
    const read = channels.get(post.channelTgId);
    if (read) read.push(post);
    else channels.set(post.channelTgId, [post]);
  }
  return [...channels.values()];
}

function indexOf(collectionId: Id): Index {
  const make = (): Index => {
    const posts = db.postsInReadingOrder(collectionId).map((p, at): Post => ({ ...p, hasMedia: false, links: [], at }));
    return { posts, channels: byChannel(posts), facts: new Map(), matches: new Kept(100), results: new Kept(6) };
  };
  // One that is still being made gets more posts; no other ever changes (ADR 0003).
  return indexes.get(collectionId, make, db.collectionStatus(collectionId) !== 'being_made');
}

/** Runs where it can be stopped: a plain `test` on a bad pattern would never come back. */
const TEST_ALL = new vm.Script('for (let i = 0; i < texts.length; i++) out[i] = re.test(texts[i]) ? 1 : 0;');

/** Which posts the pattern matches; throws `SlowPattern` when working that out takes too long. */
function matchesOf(index: Index, pattern: string): Uint8Array {
  const found = index.matches.get(pattern, () => {
    const out = new Uint8Array(index.posts.length);
    const context = vm.createContext({ re: compileAdPattern(pattern), texts: index.posts.map((p) => p.text), out });
    try {
      TEST_ALL.runInContext(context, { timeout: PATTERN_TIME_LIMIT });
      return out;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw err;
      return 'too slow';
    }
  });
  if (found === 'too slow') throw new SlowPattern(pattern);
  return found;
}

/** The verdict of every post of the collection, by its number. Throws `SlowPattern`. */
export function prefilterStored(collectionId: Id, rules: PrefilterRules): Map<number, PrefilterVerdict> {
  const index = indexOf(collectionId);
  return index.results.get(JSON.stringify(rules), () => replay(index, rules));
}

function replay(index: Index, rules: PrefilterRules): Map<number, PrefilterVerdict> {
  // A pattern that is no expression is ignored, as the walk ignores it.
  const patterns = rules.dropAdPatterns ? rules.adPatterns.filter((p) => !patternError(p)) : [];
  const matches = new Map(patterns.map((p) => [p, matchesOf(index, p)]));
  const shingles = JSON.stringify(rules.shingles);
  let facts = index.facts.get(shingles);
  if (!facts) index.facts.set(shingles, (facts = new WeakMap()));

  const prefilter = new Prefilter(
    { ...rules, adPatterns: patterns },
    {
      factsOf: (post) => {
        let known = facts.get(post);
        if (!known) facts.set(post, (known = {}));
        return known;
      },
      matches: (pattern, post) => matches.get(pattern)![(post as Post).at] === 1,
    },
  );
  const verdicts = new Map<number, PrefilterVerdict>();
  for (const posts of index.channels) {
    for (const { post, verdict } of prefilter.apply(posts)) verdicts.set(post.id, verdict);
  }
  return verdicts;
}

/** The hash is made of 64 bits in today's code, whatever a snapshot says. */
const HASH_BITS = 64;

/**
 * The rules a new selection is made with: the settings, and the numbers that are written into the
 * code as the source's snapshot has them, where it knows them and today's code can do them.
 */
export function appliedRules(
  snapshot: SelectionSnapshot | null,
  settings: PrefilterSettings,
): { rules: PrefilterRules; notes: string[] } {
  const stored = snapshot?.prefilter;
  const notes: string[] = [];
  let bits = valueOf(stored?.simhashBits) ?? HASH_BITS;
  if (bits !== HASH_BITS) {
    notes.push(
      `This selection compared duplicates by a hash of ${bits} bits. This version can only make ${HASH_BITS}, so a new set of rules compares with ${HASH_BITS}.`,
    );
    bits = HASH_BITS;
  }
  return {
    rules: {
      ...settings,
      linkOnlyMinLetters: valueOf(stored?.linkOnlyMinLetters) ?? PREFILTER_CODE_RULES.linkOnlyMinLetters,
      scriptMinLetters: valueOf(stored?.scriptMinLetters) ?? PREFILTER_CODE_RULES.scriptMinLetters,
      scriptMinShare: valueOf(stored?.scriptMinShare) ?? PREFILTER_CODE_RULES.scriptMinShare,
      simhashBits: bits,
      shingles: valueOf(stored?.shingles) ?? PREFILTER_CODE_RULES.shingles,
      languageScripts: valueOf(stored?.languageScripts) ?? PREFILTER_CODE_RULES.languageScripts,
    },
    notes,
  };
}
