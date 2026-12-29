// The planner of a post's comments (#120): from the number of comments, the way of choosing and the
// limits it gives the requests to send, and from each answer what comes next. The job sends what it
// says and the estimate runs it against a perfect thread, so the two can't differ.
//
// A place is the number of comments older than a comment: 0 for the oldest one. It doesn't move when
// new comments arrive, which ranks (counted from the newest) do.

import type { CommentWay } from '../../shared/comments.js';
import type { CommentBlock, FetchedComment } from './port.js';

/** The most comments one request returns. */
export const PAGE = 100;
/** The most comments of one block of the spread; above 250 there are more than five blocks. */
const BLOCK = 50;
/** The comments from the oldest that "most reactions or replies" chooses from. */
export const MOST_WINDOW = 1000;

export interface Limits {
  perPost: number;
  /** In percent of the post's comments; null when none is set. */
  share: number | null;
  /** What is left of the limit for the whole fetch. */
  remaining: number;
}

/** How many comments of a post are chosen at most. A share is at least one comment. */
export function capOf(count: number, { perPost, share, remaining }: Limits): number {
  const ofShare = share === null ? Infinity : Math.max(1, Math.ceil((count * share) / 100));
  return Math.max(0, Math.min(perPost, remaining, ofShare));
}

/** A run of places: `lo` up to, not with, `hi`. */
interface Span {
  lo: number;
  hi: number;
}

/**
 * The blocks of the spread for a thread of more comments than are wanted, the newest first: five of
 * a fifth each, more when a fifth is above 50. The first starts at the newest comment and the last
 * ends at the oldest.
 */
export function blocksOf(count: number, want: number): Span[] {
  const blocks = Math.min(want, Math.max(5, Math.ceil(want / BLOCK)));
  let taken = 0;
  return Array.from({ length: blocks }, (_, i) => {
    const size = Math.floor(want / blocks) + (i < want % blocks ? 1 : 0);
    // The rank of the block's newest comment.
    const start = (blocks === 1 ? 0 : Math.round((i * (count - want)) / (blocks - 1))) + taken;
    taken += size;
    return { hi: count - start, lo: count - start - size };
  });
}

export interface Window {
  offsetId: number;
  addOffset: number;
  limit: number;
}

interface Block extends Span {
  /** How many messages belong to it, and how many of them were read. */
  size: number;
  taken: number;
}

function blocksFor(way: CommentWay, count: number, cap: number): Block[] {
  if (cap <= 0) return [];
  // Only the oldest thousand; a thread that grew is read to its end.
  if (way === 'most') return [{ hi: Math.min(count, MOST_WINDOW), lo: 0, size: Infinity, taken: 0 }];
  if (way === 'spread' && cap < count) return blocksOf(count, cap).map((s) => ({ ...s, size: s.hi - s.lo, taken: 0 }));
  return [{ hi: count, lo: count - cap, size: cap, taken: 0 }];
}

interface State {
  blocks: Block[];
  lastId: number;
  /** How many comments are older than the oldest read. */
  below: number;
  ended: boolean;
}

/** A page that was reached by a jump, and is taken for right only once the next answer proves it. */
interface Pending {
  comments: FetchedComment[];
  kept: FetchedComment[];
  /** How many comments are older than its oldest, if it is where it should be. */
  below: number;
  length: number;
  before: State;
}

export interface Chosen {
  chosen: (FetchedComment & { replies: number })[];
  /** Comments that a chosen one answers and that were not chosen. */
  context: (FetchedComment & { replies: number })[];
  /** How many comments the thread has, as Telegram said last. */
  count: number;
  /** For "most": from how many of the oldest it was chosen. */
  pool: number | null;
  /** Whether every comment of the thread was read, so that answers are complete. */
  whole: boolean;
  done: boolean;
}

/** The reading of one post. `number` is what the walk or the count said; the first answer overrides it. */
export function reading(way: CommentWay, number: number, limits: Limits) {
  let count = number;
  let cap = capOf(count, limits);
  let state: State = { blocks: blocksFor(way, count, cap), lastId: 0, below: count, ended: false };
  let pending: Pending | null = null;
  /** After a block that was not where it should be: whole pages from the last good comment. */
  let pages = false;
  let started = false;
  let sent: Window & { proves: boolean } = { offsetId: 0, addOffset: 0, limit: 0, proves: false };
  const read = new Map<number, FetchedComment>();
  const kept = new Map<number, FetchedComment>();
  /** How many places of the thread were read, which a service message takes too. */
  let places = 0;

  const open = (b: Block) => b.taken < b.size && state.below > Math.max(0, b.lo);
  const target = () => state.blocks.find(open);
  /** "most" reads to the end of the thread, whatever it has in its window. */
  const done = () => state.ended || (started ? !target() && way !== 'most' : state.blocks.length === 0 || count === 0);

  function next(): Window | null {
    if (done()) return null;
    const block = target() ?? state.blocks[0]!;
    const addOffset = pages ? 0 : Math.max(0, state.below - block.hi);
    let limit = Math.min(PAGE, block.size - block.taken);
    let proves = false;
    if (pages || way === 'most') limit = PAGE;
    else if (way === 'spread' && addOffset > 0 && block === state.blocks.at(-1)) {
      // Nothing comes after it that would say where it was: asked for more, so that only at the end of
      // the thread no more than the block comes back.
      limit = PAGE;
      proves = true;
    } else if (!started && (state.blocks.length === 1 || (way === 'spread' && count <= PAGE))) {
      // One page holds whatever was wanted, also when the thread has grown since it was counted.
      limit = way === 'spread' && count <= PAGE ? PAGE : Math.min(PAGE, limits.perPost, limits.remaining);
    }
    sent = { offsetId: state.lastId, addOffset, limit, proves };
    return { offsetId: sent.offsetId, addOffset, limit };
  }

  function commit(page: Pick<Pending, 'comments' | 'kept' | 'length'>) {
    places += page.length;
    for (const c of page.comments) read.set(c.msgId, c);
    for (const c of page.kept) if (!kept.has(c.msgId)) kept.set(c.msgId, c);
  }

  /** Back to the last good comment, and on from there in whole pages. */
  function goBack(before: State) {
    state = before;
    pages = true;
    pending = null;
  }

  /** Takes the page before this answer, if the answer doesn't say it was in the wrong place; false when it was. */
  function proveLast(answer: CommentBlock): boolean {
    if (!pending) return true;
    const proven = answer.count - answer.offsetRank;
    // Older ones may have gone since, which makes it smaller; a jump that was cut short makes it bigger.
    if (proven > pending.below || pending.below - proven > pending.length) {
      if (way !== 'most') {
        goBack(pending.before);
        return false;
      }
      // It reads to the end anyway, so it only has to know where these comments were.
      for (const c of pending.comments) c.place += proven - pending.below;
    }
    commit(pending);
    pending = null;
    return true;
  }

  /** The thread has changed since it was counted: the answer is the truth and moves the blocks. True when it has to be asked again. */
  function recount(now: number): boolean {
    const jumpedPast = sent.addOffset > 0 && now < count;
    count = now;
    cap = capOf(count, limits);
    state = { blocks: blocksFor(way, count, cap), lastId: 0, below: count, ended: false };
    // A jump by the old number went too far down; it is made again by the new one.
    if (jumpedPast) started = false;
    return jumpedPast;
  }

  /** False when the answer brings nothing older, which ends the reading or sends it on in whole pages. */
  function bringsOlder(answer: CommentBlock): answer is CommentBlock & { lastId: number } {
    if (answer.lastId === null) {
      // Nothing there: past the end of a thread that has shrunk.
      if (sent.addOffset > 0 && !pages) pages = true;
      else state.ended = true;
      return false;
    }
    if (state.lastId !== 0 && answer.lastId >= state.lastId) {
      state.ended = true;
      return false;
    }
    return true;
  }

  /** Counts what an answer brought into its blocks, and keeps of it what belongs to them. */
  function keepPage(answer: CommentBlock & { lastId: number }, block: Block, below: number): void {
    const before: State = { ...state, blocks: state.blocks.map((b) => ({ ...b })) };
    const targeted = !pages && way !== 'most' && answer.length <= block.size - block.taken;
    const inBlock = (c: FetchedComment) => state.blocks.some((b) => c.place - 1 >= b.lo && c.place - 1 < b.hi);
    const keep = targeted || way === 'most' ? answer.comments : answer.comments.filter(inBlock);
    if (targeted) block.taken += answer.length;
    else {
      const top = below + answer.length;
      for (const b of state.blocks) b.taken += Math.max(0, Math.min(b.hi, top) - Math.max(b.lo, below));
    }
    state.lastId = answer.lastId;
    state.below = below;
    state.ended = !answer.older;
    const page = { comments: answer.comments, kept: keep, length: answer.length };
    if (sent.addOffset > 0 && !sent.proves) pending = { ...page, below, before };
    else commit(page);
  }

  function take(answer: CommentBlock): void {
    if (!proveLast(answer)) return;
    const first = !started;
    started = true;
    if (first && answer.count !== count && recount(answer.count)) return;
    count = answer.count;
    const block = target() ?? state.blocks[0];
    if (!block) return;
    const below = Math.max(0, answer.count - answer.offsetRank - sent.addOffset - answer.length);
    if (!bringsOlder(answer)) return;
    // More than the block came back: the jump was cut short, and the last block is not here.
    if (sent.proves && (answer.length > block.size - block.taken || answer.older)) return void (pages = true);
    keepPage(answer, block, below);
  }

  /** What is chosen of what was read so far. */
  function result(): Chosen {
    const answers = new Map<number, number>();
    for (const c of read.values()) if (c.replyTo !== null) answers.set(c.replyTo, (answers.get(c.replyTo) ?? 0) + 1);
    const counted = (c: FetchedComment) => ({ ...c, replies: answers.get(c.msgId) ?? 0 });
    const finished = done() && !pending;
    let chosen: FetchedComment[];
    let pool: number | null = null;
    if (way === 'most') {
      const window = [...read.values()].filter((c) => c.place <= Math.min(count, MOST_WINDOW));
      pool = window.length;
      const score = (c: FetchedComment) => c.reactions + (answers.get(c.msgId) ?? 0);
      // Only of the whole window can it be said which caught on. The older one first when equal.
      chosen = !finished ? [] : window.filter((c) => c.sender.kind === 'commenter').sort((a, b) => score(b) - score(a) || a.msgId - b.msgId);
    } else chosen = [...kept.values()];
    chosen = chosen.slice(0, cap);
    const picked = new Set(chosen.map((c) => c.msgId));
    const context = new Map<number, FetchedComment>();
    for (const c of chosen) {
      const answered = c.replyTo === null || picked.has(c.replyTo) ? undefined : read.get(c.replyTo);
      if (answered) context.set(answered.msgId, answered);
    }
    return {
      chosen: chosen.map(counted),
      context: [...context.values()].map(counted),
      count,
      pool,
      whole: finished && places >= count,
      done: finished,
    };
  }

  return {
    next,
    take,
    /** Takes a page that nothing proved as it is, when the job stops before its next request. */
    finish() {
      if (pending) commit(pending);
      pending = null;
    },
    result,
  };
}

/**
 * The requests a post of `number` comments takes, when the thread is that long and nothing changes:
 * the reading above against a perfect thread.
 */
export function requestsFor(way: CommentWay, number: number, limits: Limits): { addOffset: number; limit: number }[] {
  const post = reading(way, number, limits);
  const sent: { addOffset: number; limit: number }[] = [];
  for (let window = post.next(); window; window = post.next()) {
    sent.push({ addOffset: window.addOffset, limit: window.limit });
    // The ids of a perfect thread are the places plus one.
    const offsetRank = window.offsetId === 0 ? 0 : number - window.offsetId + 1;
    const start = offsetRank + window.addOffset;
    const length = Math.max(0, Math.min(window.limit, PAGE, number - start));
    const oldest = number - start - length;
    post.take({ count: number, comments: [], offsetRank, length, lastId: length === 0 ? null : oldest + 1, older: length > 0 && oldest > 0 });
  }
  return sent;
}
