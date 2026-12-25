// The numbers of the reaction to a post, worked out from the stored answers of Jev. A later channel,
// filter or export uses the same functions, so no number is worked out anywhere else.

export const STANCES = ['support', 'oppose', 'mixed', 'unrelated'] as const;
export type Stance = (typeof STANCES)[number];

/**
 * Under this confidence of Jev's a stance is unsure. A set keeps the value it was fetched with, so a
 * change here changes no finished set.
 */
export const STANCE_SURE_FROM = 0.6;

/** Under this many comments in its own denominator a number is a count, never a percentage. */
export const MIN_FOR_SHARE = 20;

/** A stored comment as the numbers need it. null: asked, no answer. Left out: not asked. */
export interface CountedComment {
  sender: 'commenter' | 'channel' | 'admin' | 'bot';
  /** Whether it has text. */
  text: boolean;
  stance?: Stance | null;
  /** How sure Jev was of the stance, 0 to 1; left out or null when it didn't say. */
  confidence?: number | null;
  /** How likely Jev finds it hostile or hateful, 0 to 1. */
  hostile?: number | null;
  /** The answers to the user's questions by id: of yes/no the probability of yes, of a choice the key. */
  own?: Record<string, number | string | null>;
}

export interface CountingRules {
  /** A post without text has nothing to be for or against, so no stance is asked under it. */
  postHasText: boolean;
  /** From which probability on a comment counts as hostile. */
  hostileFrom: number;
  /** From which confidence on a stance counts. */
  sureFrom: number;
}

export interface Reaction {
  /** The comments that are stored. */
  comments: number;
  /** Those with an answer to at least one question. */
  judged: number;
  support: number;
  oppose: number;
  mixed: number;
  unrelated: number;
  /** Judged, but Jev wasn't sure of the stance; not counted in the four above. */
  unsure: number;
  /** The hostile ones, among `hostileOf`: those with an answer to that question. */
  hostile: number;
  hostileOf: number;
  /** Asked, and an answer is missing. */
  without: number;
  /** Not asked yet. */
  open: number;
  /** Never asked: without text, or written by the channel, an anonymous admin or a bot. */
  noText: number;
  channel: number;
  admin: number;
  bot: number;
}

const nothing = (): Reaction => ({
  comments: 0,
  judged: 0,
  support: 0,
  oppose: 0,
  mixed: 0,
  unrelated: 0,
  unsure: 0,
  hostile: 0,
  hostileOf: 0,
  without: 0,
  open: 0,
  noText: 0,
  channel: 0,
  admin: 0,
  bot: 0,
});

/** Where a comment stands: whether it is asked at all, and whether what is asked of it is answered. */
export type CommentStanding = 'judged' | 'without' | 'open' | 'no_text' | 'channel' | 'admin' | 'bot';

export function standingOf(comment: CountedComment, postHasText: boolean): CommentStanding {
  // Who wrote it comes first: the channel's own picture is not one of the commenters' without text.
  if (comment.sender !== 'commenter') return comment.sender;
  if (!comment.text) return 'no_text';
  const asked = postHasText ? [comment.stance, comment.hostile] : [comment.hostile];
  if (asked.every((a) => a !== undefined && a !== null)) return 'judged';
  return asked.some((a) => a !== undefined) ? 'without' : 'open';
}

/** The stance a comment is counted with: what Jev said, or 'unsure' when it wasn't sure enough. */
export function countedStance(comment: CountedComment, rules: CountingRules): Stance | 'unsure' | null {
  if (!rules.postHasText || !comment.stance) return null;
  return (comment.confidence ?? 0) >= rules.sureFrom ? comment.stance : 'unsure';
}

export function reactionOf(comments: readonly CountedComment[], rules: CountingRules): Reaction {
  const r = nothing();
  for (const comment of comments) {
    r.comments++;
    const standing = standingOf(comment, rules.postHasText);
    if (standing === 'no_text') r.noText++;
    else if (standing === 'channel' || standing === 'admin' || standing === 'bot') r[standing]++;
    else {
      if (standing !== 'judged') r[standing]++;
      const stance = countedStance(comment, rules);
      if (stance) r[stance]++;
      if (typeof comment.hostile === 'number') {
        r.hostileOf++;
        if (comment.hostile >= rules.hostileFrom) r.hostile++;
      }
      if (stance || typeof comment.hostile === 'number') r.judged++;
    }
  }
  return r;
}

export function addReactions(reactions: readonly Reaction[]): Reaction {
  const sum = nothing();
  for (const r of reactions) for (const key of Object.keys(sum) as (keyof Reaction)[]) sum[key] += r[key];
  return sum;
}

/** Whole percentages of the counts that add up to 100; null when there are too few to speak of shares. */
export function shares(counts: readonly number[]): number[] | null {
  const of = counts.reduce((a, b) => a + b, 0);
  if (of < MIN_FOR_SHARE) return null;
  const exact = counts.map((c) => (c * 100) / of);
  const made = exact.map(Math.floor);
  // The points that rounding down lost go to those that lost most.
  const byLoss = exact.map((e, i) => i).sort((a, b) => exact[b]! - made[b]! - (exact[a]! - made[a]!) || a - b);
  for (let i = 0, missing = 100 - made.reduce((a, b) => a + b, 0); i < missing; i++) made[byLoss[i]!]!++;
  return made;
}

export interface ReactionPart {
  key: Stance | 'unsure' | 'hostile';
  count: number;
  percent: number | null;
}

/**
 * What the head of a post says, in a fixed order, so that posts stand side by side: every stance and
 * the unsure ones among the comments judged for their stance, and the hostile ones among all with an
 * answer to that question. The unsure ones are a part of the whole: most of them would take a side, so
 * without them the share that takes none would come out too high (#124).
 */
export function reactionParts(r: Reaction): ReactionPart[] {
  const keys = [...STANCES, 'unsure'] as const;
  const made = shares(keys.map((k) => r[k]));
  const parts = keys.map((key, i): ReactionPart => ({ key, count: r[key], percent: made ? made[i]! : null })).filter((p) => p.count > 0);
  if (r.hostileOf > 0) {
    const percent = r.hostileOf >= MIN_FOR_SHARE ? Math.round((r.hostile * 100) / r.hostileOf) : null;
    parts.push({ key: 'hostile', count: r.hostile, percent });
  }
  return parts;
}

/** The answers to one question of the user under a post, among the commenters' comments with text. */
export interface OwnTally {
  id: string;
  /** Those with an answer, the denominator of its shares. */
  answered: number;
  /** Asked, and no answer came. */
  without: number;
  /** Not asked yet. */
  open: number;
  /** By the key of each value. */
  counts: Record<string, number>;
}

/** The value of an answer to a question of the user: the key that is counted and filtered by. */
export const ownValue = (answer: number | string, yesFrom: number): string => (typeof answer === 'string' ? answer : answer >= yesFrom ? 'yes' : 'no');

export function ownTally(comments: readonly CountedComment[], id: string, keys: readonly string[], yesFrom: number): OwnTally {
  const tally: OwnTally = { id, answered: 0, without: 0, open: 0, counts: Object.fromEntries(keys.map((k) => [k, 0])) };
  for (const c of comments) {
    if (c.sender !== 'commenter' || !c.text) continue;
    const answer = c.own?.[id];
    if (answer === undefined) tally.open++;
    else if (answer === null) tally.without++;
    else {
      tally.answered++;
      tally.counts[ownValue(answer, yesFrom)]!++;
    }
  }
  return tally;
}
