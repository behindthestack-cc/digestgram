import { countWords } from '../../shared/words.js';
import { truncate } from '../util.js';
import type { Usage } from '../llm.js';
import type { ChannelRecord, LlmVerdict, PostRecord } from '../../shared/types.js';
import { fullEntry, gistEntry, type WriterGist, type WriterPost } from './writerEntries.js';

/**
 * What the writer gets: from a selection's surviving posts, with what the readers said of each, the
 * posts in full and the further ones as gists, within the writer's budget. Pure computation: it
 * never touches the database.
 */

/** The run's error when no post survived the prefilter and the Jev. */
export const NO_SURVIVORS_MESSAGE =
  'No posts survived filtering. Widen the lookback window, add more seeds, or lower the Jev thresholds in config.yaml.';

/** The same when posts are without an answer: they weren't dropped, and other thresholds don't bring them back. */
export const noSurvivorsMessage = (withoutAnswer: number): string =>
  withoutAnswer === 0
    ? NO_SURVIVORS_MESSAGE
    : `No posts survived filtering. ${countWords(withoutAnswer, 'post is', 'posts are')} without an answer from Jev, because a request failed or Jev refused ${withoutAnswer === 1 ? 'it' : 'them'}. ` +
      'The log says what failed. Run again before you change the window, the seeds or the thresholds.';

/**
 * The share of the writer's budget for posts in full. Most of it, because a digest quotes and states
 * facts from the text; the rest holds the gists of many more posts, so that a story that many
 * channels carry, or one that ranks just below, is not lost.
 */
export const FULL_SHARE = 0.75;

/** Length of the mechanical gist of a post the readers said nothing of. */
export const MECHANICAL_GIST_CHARS = 160;
/** A gist is a model's text: however long it is, it gets this much of the request. */
export const GIST_CHARS = 300;
/** Telegram's limit of a channel's title; a longer one is not Telegram's. */
const CHANNEL_CHARS = 128;
/** The importance of a post the readers said nothing of. */
export const MIDDLE_IMPORTANCE = 3;

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

/** The key a post goes by in the writer's input and the stored sources. */
export function postKey(p: { channelTgId: string; msgId: number }): string {
  return `${p.channelTgId}:${p.msgId}`;
}

const rank = (p: PostRecord): number => 0.55 * (p.jev?.signal ?? 0) + 0.45 * (p.jev?.relevance ?? 0);

/** A post that the readers said nothing of goes on with its first words and a middle importance. */
export function standInVerdict(text: string): LlmVerdict {
  return { keep: true, gist: truncate(text.replace(/\s+/g, ' '), MECHANICAL_GIST_CHARS), topic: '', importance: MIDDLE_IMPORTANCE };
}

export interface CorpusInput {
  /** Surviving posts, each with what the readers said of it in `llm`, or nothing. */
  posts: PostRecord[];
  channels: ChannelRecord[];
  /** The budget of the two lists, in characters as they are sent. */
  maxInputChars: number;
}

export interface WriterSelection {
  full: WriterPost[];
  gists: WriterGist[];
  channels: { title: string; username: string | null; participants: number | null }[];
}

/**
 * By importance; inside one importance the best post of each channel first, then the second best of
 * each, and so on, so that one channel can't fill the digest.
 */
function byPriority(posts: PostRecord[]): { post: PostRecord; verdict: LlmVerdict }[] {
  const all = posts.map((post) => ({ post, verdict: post.llm ?? standInVerdict(post.text), turn: 0 }));
  all.sort((a, b) => rank(b.post) - rank(a.post) || b.post.views - a.post.views);
  const seen = new Map<string, number>();
  for (const one of all) {
    const group = `${one.verdict.importance}:${one.post.channelTgId}`;
    one.turn = seen.get(group) ?? 0;
    seen.set(group, one.turn + 1);
  }
  // The sort is stable: within one importance and turn, the order above stays.
  return all.sort((a, b) => b.verdict.importance - a.verdict.importance || a.turn - b.turn);
}

/** An id no shorter than any the request gives, so that the count is never below what is sent. */
const ID = 'q00000';
/** What one entry adds to its list as it is sent. */
const costOf = (entry: unknown): number => JSON.stringify([entry], null, 1).length - 2;

const fullPost = (post: PostRecord, verdict: LlmVerdict): WriterPost => ({
  key: postKey(post),
  channel: truncate(post.channelTitle ?? post.channelTgId, CHANNEL_CHARS),
  username: post.channelUsername ?? null,
  date: post.date,
  views: post.views,
  importance: verdict.importance,
  gist: truncate(verdict.gist, GIST_CHARS),
  text: post.text,
});

/** The post cut to the longest beginning that fits into `budget`. */
function cutTo(post: WriterPost, budget: number): WriterPost {
  const cut = (chars: number): WriterPost => ({ ...post, text: truncate(post.text, chars), cut: true });
  let low = 1;
  let high = post.text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (costOf(fullEntry(cut(middle), ID)) <= budget) low = middle;
    else high = middle - 1;
  }
  return cut(low);
}

export function selectWriterPosts({ posts, channels, maxInputChars }: CorpusInput): WriterSelection {
  const ordered = byPriority(posts).map(({ post, verdict }) => {
    const full = fullPost(post, verdict);
    return { full, cost: costOf(fullEntry(full, ID)) };
  });
  // The brackets of the two lists.
  const budget = maxInputChars - 4;
  const allFit = ordered.reduce((sum, p) => sum + p.cost, 0) <= budget;
  const forFull = allFit ? budget : Math.floor(budget * FULL_SHARE);

  const full: WriterPost[] = [];
  const rest: WriterPost[] = [];
  let used = 0;
  ordered.forEach(({ full: post, cost }, i) => {
    if (used + cost <= forFull) {
      full.push(post);
      used += cost;
    } else if (i === 0) {
      // The most important post goes in, whole where the budget allows, else cut to it.
      const first = cost <= budget ? post : cutTo(post, budget);
      full.push(first);
      used += costOf(fullEntry(first, ID));
    } else rest.push(post);
  });

  const gists: WriterGist[] = [];
  for (const { key, channel, date, importance, gist } of rest) {
    const entry = { key, channel, date, importance, gist };
    const cost = costOf(gistEntry(entry, ID));
    if (used + cost > budget) break;
    gists.push(entry);
    used += cost;
  }

  return {
    full,
    gists,
    channels: channels
      .filter((c) => c.status !== 'queued' && c.status !== 'failed')
      .map((c) => ({ title: c.title, username: c.username, participants: c.participants })),
  };
}
