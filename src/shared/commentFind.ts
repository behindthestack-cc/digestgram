// Finding posts of a comment set by the reaction they got, and comparing its channels (#123). One
// module without a database or a browser says what a filter and a sorting mean, and how they stand in
// the address, so that the page and whatever later asks it on the server can't differ.

import { addReactions, MIN_FOR_SHARE, reactionParts, shares, type OwnTally, type Reaction } from './commentNumbers.js';
import type { SetQuestion } from './commentQuestions.js';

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

/** How many comments have to be for or against before the two are compared; "mixed" is neither. */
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
  /** By a share, or by the number of comments under the post. */
  sort: Measure | 'comments';
  /** The lowest first. */
  asc: boolean;
  /** Also the posts with too few comments to say. */
  showLeft: boolean;
  /** One post alone, as a link from another page means it. */
  post: number | null;
}

export const NO_FIND: Find = { ready: null, hostile: HOSTILE_DEFAULT, share: null, least: null, sort: 'comments', asc: false, showLeft: false, post: null };

export const isFinding = (f: Find): boolean => f.ready !== null || f.share !== null || f.least !== null || f.sort !== 'comments' || f.asc;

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

/** Why a post can't be said yes or no to: too few judged, too few for or against, too few answers to the own question. */
export type LeftWhy = 'judged' | 'sides' | 'answers';

export interface Found<P> {
  found: P[];
  left: { post: P; why: LeftWhy }[];
}

/** The comments that a share of a stance rests on. */
export const stanceJudged = (r: Reaction) => r.support + r.oppose + r.mixed + r.unrelated + r.unsure;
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

/** What one condition says of a post: that it meets it or doesn't, or why that can't be said. */
type Verdict = 'yes' | 'no' | LeftWhy;
const yesIf = (meets: boolean): Verdict => (meets ? 'yes' : 'no');

function shareVerdict(p: Findable, of: Measure, from: number): Verdict {
  const { judged, percent } = measured(p, of);
  if (judged < MIN_FOR_SHARE) return of.startsWith('q:') ? 'answers' : 'judged';
  return yesIf(percent >= from);
}

function readyVerdict(p: Findable, ready: Ready, hostileFrom: number): Verdict {
  if (ready === 'hostile') return shareVerdict(p, 'hostile', hostileFrom);
  const r = p.reaction;
  if (stanceJudged(r) < MIN_FOR_SHARE) return 'judged';
  if (r.support + r.oppose < MIN_SIDES) return 'sides';
  if (ready === 'against') return yesIf(r.oppose > r.support);
  return yesIf(r.support > r.oppose && (ready === 'for' || r.hostile >= MIN_HOSTILE));
}

/**
 * The posts that a filter means, in the asked order, and those it can't say anything about. A post
 * that fails any condition is in neither, whatever the others say.
 */
export function findPosts<P extends Findable>(posts: readonly P[], find: Find): Found<P> {
  const { ready, share, least, sort } = find;
  const found: P[] = [];
  const left: Found<P>['left'] = [];
  for (const post of posts) {
    if (find.post !== null && post.postId !== find.post) continue;
    const verdicts: Verdict[] = [
      yesIf(least === null || commentsOf(post) >= least),
      ready ? readyVerdict(post, ready, find.hostile) : 'yes',
      share ? shareVerdict(post, share.of, share.from) : 'yes',
      // A post has a place in the order only where it has a share.
      sort === 'comments' ? 'yes' : shareVerdict(post, sort, 0),
    ];
    if (verdicts.includes('no')) continue;
    const why = verdicts.find((v): v is LeftWhy => v !== 'yes' && v !== 'no');
    if (why) left.push({ post, why });
    else found.push(post);
  }
  // By the share as it is shown, then as it is exactly: rounded so that they add up to 100, the two can differ in order.
  const values = (p: P): [number, number] => {
    if (sort === 'comments') return [commentsOf(p), 0];
    const { count, judged, percent } = measured(p, sort);
    return [percent, count / judged];
  };
  const placed = found.map((post) => ({ post, by: values(post) }));
  // A stable sorting, so equal posts keep the order of the set.
  placed.sort((a, b) => (find.asc ? 1 : -1) * (a.by[0] - b.by[0] || a.by[1] - b.by[1]));
  return { found: placed.map((p) => p.post), left };
}

/** Without a share or an order by a question that the set doesn't have, such as from another set's address. */
export function findIn(find: Find, questions: readonly SetQuestion[]): Find {
  const has = (of: Measure | 'comments') => !of.startsWith('q:') || questions.some((q) => q.values.some((v) => of === `q:${q.id}:${v.key}`));
  return { ...find, share: find.share && has(find.share.of) ? find.share : null, sort: has(find.sort) ? find.sort : 'comments' };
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
  if (find.sort !== 'comments') params.set('sort', find.sort);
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
    sort: measureIn(params.get('sort')) ?? 'comments',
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
