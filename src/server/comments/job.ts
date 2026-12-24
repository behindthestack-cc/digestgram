// A fetch of comments: a job, and so a run. It reads the newest comments of posts of a finished
// selection with the user's Telegram account, and changes nothing on Telegram. Then Jev judges them.

import * as db from '../db.js';
import * as sets from '../db/comments.js';
import { getConfig } from '../config.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { status } from '../telegram.js';
import { appVersion } from '../version.js';
import { STANCE_SURE_FROM } from '../../shared/commentNumbers.js';
import { YES_FROM } from '../../shared/commentQuestions.js';
import { countWords } from '../../shared/words.js';
import type { CommentChoice, CommentSettings } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { planned } from './choose.js';
import { judgeInto, judgingBlocker } from './judge.js';
import { mtprotoComments } from './mtproto.js';
import { CommentsError, type ChannelHandle, type CommentsFailure, type CommentsPort } from './port.js';

export type StartResult = { ok: true; runId: Id; commentSetId: Id } | { ok: false; error: string; status?: number };

export async function startCommentFetch(selectionId: Id, choice: CommentChoice): Promise<StartResult> {
  const record = db.selectionRecord(selectionId);
  if (!record) return { ok: false, error: 'Selection not found.', status: 404 };
  if (record.status !== 'finished') {
    return { ok: false, error: 'Comments can be fetched for a finished selection only. This one is not complete.' };
  }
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
    choose: 'newest',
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
  stats.comments = { posts: posts.length, done: 0, read: 0 };
  const { runId, setId } = sets.createCommentsRun({ selectionId, stats, settings, posts, questions: choice.questions });
  runJob(runId, (ledger) => fetchInto(ledger, setId, record.collectionId, kept, settings));
  return { ok: true, runId, commentSetId: setId };
}

/** Why the job ends as failed, for the failures that no other post would get past. */
const FATAL: Partial<Record<CommentsFailure, string>> = {
  login: 'Telegram is not connected any more: the login has ended. Connect it again in Setup, then fetch again. What was read stays.',
  flood: 'Telegram asked us to slow down for longer than telegram.floodWaitMaxSeconds allows. What was read stays. Try again later.',
  connection: 'Telegram gave no answer: the connection was lost, or Telegram has a fault. What was read stays. Try again later.',
};

class Cancelled extends Error {}

/** A channel that was found, or why its posts are not read. */
type FoundChannel = ChannelHandle | 'private' | 'channel_gone' | 'error';

/**
 * The fetch itself. Nothing that comes from Telegram's library goes into an event, an error or the
 * console: its words can name an account.
 */
async function fetchInto(ledger: RunLedger, setId: Id, collectionId: Id, kept: sets.PostToRead[], settings: CommentSettings): Promise<void> {
  try {
    ledger.phase('comments');
    await readPosts(ledger, setId, collectionId, kept, settings);
  } catch (err) {
    if (err instanceof Cancelled) return ledger.cancelled();
    const why = err instanceof CommentsError ? FATAL[err.kind] : undefined;
    if (!why) console.error(`[comments] the fetch stopped on ${err instanceof Error ? err.constructor.name : typeof err}`);
    return ledger.fail(why ?? 'The fetch stopped because of an error in Digestgram. What was read stays.');
  }
  sets.finishCommentSet(setId);
  // Only a fetch that ran to its end is judged by itself; the page of the set offers the others.
  // Without a key or with Jev off the form has said so, and the page of the set says it again.
  if (judgingBlocker()) return ledger.done(null);
  await judgeInto(ledger, setId);
}

async function readPosts(ledger: RunLedger, setId: Id, collectionId: Id, kept: sets.PostToRead[], settings: CommentSettings): Promise<void> {
  const port = mtprotoComments(sets.hashOfCollection(collectionId));
  const channels = new Map<string, FoundChannel>();
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const set = sets.commentSetView(setId)!;
  const toRead = set.posts.filter((p) => p.state === 'not_reached');
  const progress = { posts: set.posts.length, done: set.posts.length - toRead.length, read: 0 };
  let remaining = settings.total;
  const stopIfAsked = () => {
    if (ledger.cancelRequested()) throw new Cancelled();
  };
  const report = () => {
    ledger.commentsFetched({ ...progress });
    ledger.checkpoint();
  };
  const onRead = (comments: number) => {
    remaining -= comments;
    progress.read += comments;
    report();
  };

  for (const { postId } of toRead) {
    stopIfAsked();
    if (remaining <= 0) sets.setPostState(setId, postId, 'left_out');
    else {
      const post = byId.get(postId)!;
      const channel = await channelOf(port, channels, post);
      if (typeof channel === 'string') sets.setPostState(setId, postId, channel);
      else {
        const read = await readPost({ port, setId, collectionId, postId, channel, post, perPost: settings.perPost, remaining, stopIfAsked, onRead });
        ledger.event('log', 'info', `Post ${progress.done + 1} of ${progress.posts}: ${countWords(read, 'comment')} read`);
      }
    }
    progress.done++;
    report();
  }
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

/** Where a failure leaves a post; one that no other post would get past is thrown on. */
function stateOfFailure(err: unknown): 'no_thread' | 'private' | 'channel_gone' | 'error' {
  if (!(err instanceof CommentsError) || FATAL[err.kind]) throw err;
  switch (err.kind) {
    case 'no_thread':
    case 'private':
      return err.kind;
    case 'channel_gone':
    case 'not_found':
      return 'channel_gone';
    default:
      return 'error';
  }
}

/** The newest comments of one post, page by page. Returns how many were stored. */
async function readPost(job: {
  port: CommentsPort;
  setId: Id;
  collectionId: Id;
  postId: number;
  channel: ChannelHandle;
  post: sets.PostToRead;
  perPost: number;
  remaining: number;
  stopIfAsked: () => void;
  /** Told after every page, with the comments it added. */
  onRead: (comments: number) => void;
}): Promise<number> {
  const { port, setId, collectionId, postId, channel, post, perPost, remaining } = job;
  const want = Math.min(perPost, remaining);
  let read = 0;
  let offsetId = 0;
  for (;;) {
    job.stopIfAsked();
    let block;
    try {
      block = await port.readBlock(channel, post.msgId, { offsetId, addOffset: 0, limit: Math.min(100, want - read) });
    } catch (err) {
      const state = stateOfFailure(err);
      // Telegram doesn't say why there is no thread; that the post had comments tells the two reasons apart.
      const hadComments = read > 0 || (typeof post.comments === 'number' && post.comments > 0);
      sets.setPostState(setId, postId, state !== 'no_thread' ? state : hadComments ? 'closed' : 'none');
      return read;
    }
    const comments = block.comments.slice(0, want - read);
    // The next page begins after the oldest message of this one, comment or not.
    const stuck = offsetId !== 0 && block.lastId !== null && block.lastId >= offsetId;
    const done = read + comments.length >= want || !block.older || stuck;
    const stored = sets.saveBlock(setId, collectionId, postId, {
      comments,
      total: block.count,
      state: !done ? 'reading' : block.count === 0 && read + comments.length === 0 ? 'none' : 'read',
      cut: perPost > remaining,
    });
    read += stored;
    job.onRead(stored);
    if (done) return read;
    offsetId = block.lastId!;
  }
}
