// A fetch of comments: a job, and so a run. It reads comments of kept posts of a selection with
// the user's Telegram account, chosen as the user says, and changes nothing on Telegram. Then Jev
// judges them.

import * as db from '../db.js';
import * as sets from '../db/comments.js';
import { getConfig } from '../config.js';
import { runJob, type RunLedger } from '../runs.js';
import { status } from '../telegram.js';
import { countingRequests } from '../telegramCount.js';
import { appVersion } from '../version.js';
import { STANCE_SURE_FROM } from '../../shared/commentNumbers.js';
import { YES_FROM } from '../../shared/commentQuestions.js';
import { countWords } from '../../shared/words.js';
import type { CommentChoice, CommentSettings } from '../../shared/comments.js';
import type { Id, RunStats } from '../../shared/types.js';
import { planned } from './choose.js';
import { endComments, judgeInto, judgingBlocker } from './judge.js';
import { mtprotoComments } from './mtproto.js';
import { CommentsError, type ChannelHandle, type CommentsPort } from './port.js';
import { readPost } from './read.js';
import { Cancelled, FATAL, stateOfFailure } from './stops.js';
import { heldAtStop } from '../stop.js';

const STILL_BEING_MADE = 'This selection is still being made. Fetch its comments when that is done.';

export type StartResult = { ok: true; runId: Id; commentSetId: Id } | { ok: false; error: string; status?: number };

export async function startCommentFetch(selectionId: Id, choice: CommentChoice): Promise<StartResult> {
  const record = db.selectionRecord(selectionId);
  if (!record) return { ok: false, error: 'Selection not found.', status: 404 };
  // An incomplete selection never changes any more, so its kept posts are known, as for a question.
  if (record.status === 'being_made') return { ok: false, error: STILL_BEING_MADE };
  if (!(await status()).authorized) return { ok: false, error: 'Telegram is not connected. Finish the setup wizard first.' };

  const kept = sets.keptPosts(selectionId);
  if (choice.posts === 'marked') {
    const ids = new Set(kept.map((p) => p.postId));
    if ((choice.marked ?? []).some((id) => !ids.has(id))) return { ok: false, error: 'A marked post is not one of this selection.' };
  }
  const posts = planned(kept, choice);
  if (posts.length === 0) return { ok: false, error: 'This selection has no posts to fetch comments for.' };

  const settings: CommentSettings = {
    version: 1,
    choose: choice.choose,
    share: choice.share,
    posts: choice.posts,
    most: choice.posts === 'most' ? choice.most! : null,
    marked: choice.posts === 'marked' ? posts.length : null,
    perPost: choice.perPost,
    total: choice.total,
    hostileFrom: getConfig().comments.hostileFrom,
    sureFrom: STANCE_SURE_FROM,
    yesFrom: YES_FROM,
  };
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.comments = { posts: posts.length, done: 0, read: 0, postsWithComments: 0 };
  const { runId, setId } = sets.createCommentsRun({ selectionId, stats, settings, posts, questions: choice.questions });
  runJob(runId, (ledger) => fetchInto(ledger, setId, record.collectionId, kept, settings, posts.length));
  return { ok: true, runId, commentSetId: setId };
}

/** A channel that was found, or why its posts are not read. */
type FoundChannel = ChannelHandle | 'private' | 'channel_gone' | 'error';

/**
 * The fetch itself. Nothing that comes from Telegram's library goes into an event, an error or the
 * console: its words can name an account.
 */
async function fetchInto(ledger: RunLedger, setId: Id, collectionId: Id, kept: sets.PostToRead[], settings: CommentSettings, posts: number): Promise<void> {
  const progress = { posts, done: 0, read: 0, postsWithComments: 0, requests: 0 };
  /** Said once, however the fetch ended, and before the run says that it did. */
  const sayRequests = () => {
    ledger.count((stats) => {
      stats.comments = { ...progress };
    });
    ledger.event('log', 'info', `${countWords(progress.requests, 'request')} to Telegram`);
  };
  try {
    ledger.phase('comments');
    await countingRequests(progress, () => readPosts(ledger, setId, collectionId, kept, settings, progress)).finally(sayRequests);
  } catch (err) {
    if (err instanceof Cancelled) return ledger.cancelled();
    const why = err instanceof CommentsError ? FATAL[err.kind] : undefined;
    if (!why) console.error(`[comments] the fetch stopped on ${err instanceof Error ? err.constructor.name : typeof err}`);
    return ledger.fail(why ?? 'The fetch stopped because of an error in Digestgram. What was read stays.');
  }
  await heldAtStop();
  sets.finishCommentSet(setId);
  // Only a fetch that ran to its end is judged by itself; the page of the set offers the others.
  // Without a key or with Jev off the form has said so, and the page of the set says it again.
  if (judgingBlocker()) return endComments(ledger);
  await judgeInto(ledger, setId);
}

async function readPosts(
  ledger: RunLedger, setId: Id, collectionId: Id, kept: sets.PostToRead[], settings: CommentSettings,
  /** Kept up to date as the posts are read, for the caller to say at the end. */
  progress: NonNullable<RunStats['comments']>,
): Promise<void> {
  const port = mtprotoComments(sets.hashOfCollection(collectionId));
  const channels = new Map<string, FoundChannel>();
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const stopIfAsked = () => {
    if (ledger.cancelRequested()) throw new Cancelled();
  };
  await askNumbers(ledger, { port, channels, setId, kept, settings, stopIfAsked });

  const set = sets.commentSetView(setId)!;
  const toRead = set.posts.filter((p) => p.state === 'not_reached');
  Object.assign(progress, { posts: set.posts.length, done: set.posts.length - toRead.length });
  const withComments = new Set<number>();
  let remaining = settings.total;
  const report = () => {
    ledger.count((stats) => {
      stats.comments = { ...progress };
    });
    ledger.checkpoint();
  };
  const onRead = (postId: number, comments: number) => {
    remaining -= comments;
    progress.read += comments;
    if (comments > 0) withComments.add(postId);
    progress.postsWithComments = withComments.size;
    report();
  };

  for (const { postId, total } of toRead) {
    stopIfAsked();
    if (remaining <= 0) sets.setPostState(setId, postId, 'left_out');
    else {
      const post = byId.get(postId)!;
      const channel = await channelOf(port, channels, post);
      if (typeof channel === 'string') sets.setPostState(setId, postId, channel);
      else {
        const read = await readPost({
          port, setId, collectionId, postId, channel, post, number: total!,
          way: settings.choose, limits: { perPost: settings.perPost, share: settings.share ?? null, remaining }, stopIfAsked,
          onRead: (comments) => onRead(postId, comments),
        });
        ledger.event('log', 'info', `Post ${progress.done + 1} of ${progress.posts}: ${countWords(read, 'comment')} read`);
      }
    }
    progress.done++;
    report();
  }
}

/**
 * Asks the posts that have no stored number for it, one request each, and then makes the order of the
 * posts anew: who has the most comments is only known now.
 */
async function askNumbers(
  ledger: RunLedger,
  job: { port: CommentsPort; channels: Map<string, FoundChannel>; setId: Id; kept: sets.PostToRead[]; settings: CommentSettings; stopIfAsked: () => void },
): Promise<void> {
  const { port, channels, setId, kept, settings } = job;
  const set = sets.commentSetView(setId)!;
  const unknown = set.posts.filter((p) => p.state === 'not_reached' && p.total === null);
  if (unknown.length === 0) return;
  ledger.event('log', 'info', `Asking how many comments ${countWords(unknown.length, 'post has', 'posts have')}`);
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const learned = new Map<number, number>();
  const failed: number[] = [];
  for (const { postId } of unknown) {
    job.stopIfAsked();
    const post = byId.get(postId)!;
    const channel = await channelOf(port, channels, post);
    let state: 'none' | 'private' | 'channel_gone' | 'error';
    if (typeof channel === 'string') state = channel;
    else {
      try {
        const { count } = await port.readBlock(channel, post.msgId, { offsetId: 0, addOffset: 0, limit: 1 });
        sets.learnNumber(setId, postId, count);
        learned.set(postId, count);
        continue;
      } catch (err) {
        const why = stateOfFailure(err);
        state = why === 'no_thread' ? 'none' : why;
      }
    }
    sets.setPostState(setId, postId, state);
    failed.push(postId);
  }
  const listed = new Set(set.posts.map((p) => p.postId));
  const known = kept
    .filter((p) => listed.has(p.postId) && !failed.includes(p.postId))
    .map((p) => ({ ...p, comments: learned.get(p.postId) ?? p.comments }));
  const choice = { choose: settings.choose, share: settings.share ?? null, posts: settings.posts, most: settings.most ?? undefined, marked: [...listed], perPost: settings.perPost, total: settings.total };
  sets.arrangePosts(setId, [...planned(known, choice).map((p) => p.postId), ...failed]);
}

/** The channel of a post, found once for each channel. */
async function channelOf(port: CommentsPort, channels: Map<string, FoundChannel>, post: sets.PostToRead): Promise<FoundChannel> {
  const known = channels.get(post.channelTgId);
  if (known) return known;
  let found: FoundChannel = 'channel_gone';
  if (post.username) {
    try {
      const channel = await port.findChannel(post.username);
      // A public name can belong to another channel by now.
      if (channel.tgId === post.channelTgId) found = channel;
    } catch (err) {
      const state = stateOfFailure(err);
      // Only finding a channel is asked here, so nothing says that a post was closed.
      found = state === 'no_thread' ? 'error' : state;
    }
  }
  channels.set(post.channelTgId, found);
  return found;
}
