// Finding posts of a comment set by the reaction they got, and comparing its channels (#123). One
// module without a database or a browser says what a filter and a sorting mean, and how they stand in
// the address, so that the page and whatever later asks it on the server can't differ.

import { addReactions, MIN_FOR_SHARE, reactionParts, shares, type OwnTally, type Reaction } from './commentNumbers.js';

/** What a post can be filtered and sorted by a share of: the app's numbers, or a value of a question of the set. */
export const MEASURES = ['support', 'oppose', 'mixed', 'unsure', 'hostile'] as const;
export type Measure = (typeof MEASURES)[number] | `q:${string}:${string}`;

/** A value of the user's own question, by the question's id and the value's key, as `?show=` names it. */
const OWN = /^q:[\w-]+:(yes|no|none|o\d{1,2})$/;
const measureIn = (value: string | null): Measure | null =>
  value !== null && ((MEASURES as readonly string[]).includes(value) || OWN.test(value)) ? (value as Measure) : null;

/** The ready filters, one click each. */
export const READY = ['against', 'for', 'hostile', 'for-hostile'] as const;
export type Ready = (typeof READY)[number];

/** How many comments have to take a side before for and against are compared. */
export const MIN_SIDES = 5;
/** How many hostile ones "more for than against, but with hostile comments" needs. */
export const MIN_HOSTILE = 3;
/** The limit of "many hostile comments" until another is chosen, in percent. */
export const HOSTILE_DEFAULT = 20;

export interface Find {
  ready: Ready | null;
  /** The limit of "many hostile comments", in percent. */
  hostile: number;
  /** "At least 60 % oppose". */
  share: { of: Measure; from: number } | null;
  /** At least this many comments under the post. */
  least: number | null;
  /** null: the order of the set, the posts with the most comments first. */
  sort: Measure | 'comments' | null;
  /** The lowest first. */
  asc: boolean;
  /** Also the posts with too few comments to say. */
  showLeft: boolean;
  /** One post alone, as a link from another page means it. */
  post: number | null;
}

export const NO_FIND: Find = { ready: null, hostile: HOSTILE_DEFAULT, share: null, least: null, sort: null, asc: false, showLeft: false, post: null };

export const isFinding = (f: Find): boolean => f.ready !== null || f.share !== null || f.least !== null || f.sort !== null;

export interface Findable {
  postId: number;
  channelId: string;
  channelTitle: string;
  total: number | null;
  read: number;
  reaction: Reaction;
  /** The answers to the set's own questions. */
  own: readonly OwnTally[];
}

/** Why a post can't be said yes or no to: too few judged, too few that take a side, too few answers to the own question. */
export type LeftWhy = 'judged' | 'sides' | 'answers';

export interface Found<P> {
  found: P[];
  left: { post: P; why: LeftWhy }[];
}

const stanceJudged = (r: Reaction) => r.support + r.oppose + r.mixed + r.unrelated + r.unsure;
const sided = (r: Reaction) => r.support + r.oppose + r.mixed;
const commentsOf = (p: Findable) => p.total ?? p.read;

/** How many comments a measure of a post rests on, how many of them it counts, and the share as the post shows it. */
function measured(p: Findable, of: Measure): { judged: number; count: number; percent: number } {
  const r = p.reaction;
  if (of.startsWith('q:')) {
    const [, id, key] = of.split(':') as [string, string, string];
    const tally = p.own.find((t) => t.id === id);
    const counts = Object.entries(tally?.counts ?? {});
    const at = counts.findIndex(([value]) => value === key);
    const percent = shares(counts.map(([, n]) => n))?.[at] ?? 0;
    return { judged: tally?.answered ?? 0, count: counts[at]?.[1] ?? 0, percent };
  }
  const builtIn = of as (typeof MEASURES)[number];
  return {
    judged: builtIn === 'hostile' ? r.hostileOf : stanceJudged(r),
    count: r[builtIn],
    percent: reactionParts(r).find((part) => part.key === builtIn)?.percent ?? 0,
  };
}

/** Why the post is left out by what is asked; null when it can be answered. */
function whyLeft(p: Findable, find: Find): LeftWhy | null {
  const r = p.reaction;
  if (find.ready === 'hostile' && r.hostileOf < MIN_FOR_SHARE) return 'judged';
  if (find.ready && find.ready !== 'hostile') {
    if (stanceJudged(r) < MIN_FOR_SHARE) return 'judged';
    if (sided(r) < MIN_SIDES) return 'sides';
  }
  for (const of of [find.share?.of, find.sort === 'comments' ? null : find.sort]) {
    if (of && measured(p, of).judged < MIN_FOR_SHARE) return of.startsWith('q:') ? 'answers' : 'judged';
  }
  return null;
}

function isReady(p: Findable, find: Find): boolean {
  const r = p.reaction;
  switch (find.ready) {
    case null:
      return true;
    case 'against':
      return r.oppose > r.support;
    case 'for':
      return r.support > r.oppose;
    case 'for-hostile':
      return r.support > r.oppose && r.hostile >= MIN_HOSTILE;
    case 'hostile':
      return measured(p, 'hostile').percent >= find.hostile;
  }
}

/**
 * The posts that a filter means, in the asked order, and those it can't say anything about. A post
 * that fails a condition is in neither.
 */
export function findPosts<P extends Findable>(posts: readonly P[], find: Find): Found<P> {
  const found: P[] = [];
  const left: Found<P>['left'] = [];
  for (const post of posts) {
    if (find.post !== null && post.postId !== find.post) continue;
    if (find.least !== null && commentsOf(post) < find.least) continue;
    const why = whyLeft(post, find);
    if (why) left.push({ post, why });
    else if (isReady(post, find) && (!find.share || measured(post, find.share.of).percent >= find.share.from)) found.push(post);
  }
  const sort = find.sort;
  if (sort) {
    const value = (p: P) => {
      if (sort === 'comments') return commentsOf(p);
      const { count, judged } = measured(p, sort);
      return count / judged;
    };
    // A stable sorting, so equal posts keep the order of the set.
    found.sort((a, b) => (find.asc ? value(a) - value(b) : value(b) - value(a)));
  }
  return { found, left };
}

// ---------------------------------------------------------------- the address

const whole = (value: string | null, max = Number.MAX_SAFE_INTEGER): number | null => {
  if (value === null || !/^\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= max ? n : null;
};
const oneOf = <T extends string>(of: readonly T[], value: string | null): T | null => (of.includes(value as T) ? (value as T) : null);

export function findToParams(find: Find): URLSearchParams {
  const params = new URLSearchParams();
  if (find.ready) params.set('show', find.ready);
  if (find.hostile !== HOSTILE_DEFAULT) params.set('hostile', String(find.hostile));
  if (find.share) params.set('share', `${find.share.of}:${find.share.from}`);
  if (find.least !== null) params.set('least', String(find.least));
  if (find.sort) params.set('sort', find.sort);
  if (find.asc) params.set('dir', 'asc');
  if (find.showLeft) params.set('left', '1');
  if (find.post !== null) params.set('post', String(find.post));
  return params;
}

export function findFromParams(params: URLSearchParams): Find {
  const share = /^(.*):(\d+)$/.exec(params.get('share') ?? '');
  const measure = measureIn(share?.[1] ?? null);
  const percent = whole(share?.[2] ?? null, 100);
  return {
    ready: oneOf(READY, params.get('show')),
    hostile: whole(params.get('hostile'), 100) ?? HOSTILE_DEFAULT,
    share: measure && percent ? { of: measure, from: percent } : null,
    least: whole(params.get('least')),
    sort: params.get('sort') === 'comments' ? 'comments' : measureIn(params.get('sort')),
    asc: params.get('dir') === 'asc',
    showLeft: params.get('left') === '1',
    post: whole(params.get('post')),
  };
}

// ---------------------------------------------------------------- channels

export interface ChannelReaction {
  channelId: string;
  channelTitle: string;
  /** Its posts that have comments here. */
  posts: number;
  reaction: Reaction;
  own: OwnTally[];
}

/** The answers to the set's questions over many posts. */
export function addTallies(posts: readonly (readonly OwnTally[])[]): OwnTally[] {
  const sums = new Map<string, OwnTally>();
  for (const tally of posts.flat()) {
    const sum = sums.get(tally.id);
    if (!sum) sums.set(tally.id, { ...tally, counts: { ...tally.counts } });
    else {
      for (const key of ['answered', 'without', 'open'] as const) sum[key] += tally[key];
      for (const [value, n] of Object.entries(tally.counts)) sum.counts[value] = (sum.counts[value] ?? 0) + n;
    }
  }
  return [...sums.values()];
}

/** The channels of a set, each with the comments of its posts put together, the most judged first. */
export function channelsOf(posts: readonly Findable[]): ChannelReaction[] {
  const by = new Map<string, Findable[]>();
  for (const p of posts) {
    const list = by.get(p.channelId);
    if (list) list.push(p);
    else by.set(p.channelId, [p]);
  }
  return [...by.values()]
    .map((list) => ({
      channelId: list[0]!.channelId,
      channelTitle: list[0]!.channelTitle,
      posts: list.filter((p) => p.read > 0).length,
      reaction: addReactions(list.map((p) => p.reaction)),
      own: addTallies(list.map((p) => p.own)),
    }))
    .sort((a, b) => b.reaction.judged - a.reaction.judged);
}
