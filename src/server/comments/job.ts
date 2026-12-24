// A fetch of comments: a job, and so a run. It reads the newest comments of posts of a finished
// selection with the user's Telegram account, and changes nothing on Telegram.

import * as db from '../db.js';
import * as sets from '../db/comments.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import * as tg from '../telegram.js';
import { appVersion } from '../version.js';
import type { CommentChoice, CommentSettings } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { planned } from './choose.js';
import { mtprotoComments } from './mtproto.js';
import { CommentsError, type ChannelHandle, type CommentsFailure, type CommentsPort } from './port.js';

export type StartResult = { ok: true; runId: Id; commentSetId: Id } | { ok: false; error: string; status?: number };

export async function startCommentFetch(selectionId: Id, choice: CommentChoice): Promise<StartResult> {
  const record = db.selectionRecord(selectionId);
  if (!record) return { ok: false, error: 'Selection not found.', status: 404 };
  if (record.status !== 'finished') {
    return { ok: false, error: 'Comments can be fetched for a finished selection only. This one is not complete.' };
  }
  if (!(await tg.status()).authorized) return { ok: false, error: 'Telegram is not connected. Finish the setup wizard first.' };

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
  };
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.comments = { posts: posts.length, done: 0, read: 0 };
  const { runId, setId } = sets.createCommentsRun({ selectionId, stats, settings, posts });
  runJob(runId, (ledger) => fetchInto(ledger, setId, record.collectionId, kept, settings));
  return { ok: true, runId, commentSetId: setId };
}

/** Why the job ends as failed, for the failures that no other post would get past. */
const FATAL: Partial<Record<CommentsFailure, string>> = {
  login: 'Telegram is not connected any more: the login has ended. Connect it again in Setup, then fetch again. What was read stays.',
  flood: 'Telegram asked us to slow down for longer than telegram.floodWaitMaxSeconds allows. What was read stays. Try again later.',
  connection: 'The connection to Telegram was lost. What was read stays.',
};

class Cancelled extends Error {}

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
  ledger.done(null);
}

async function readPosts(ledger: RunLedger, setId: Id, collectionId: Id, kept: sets.PostToRead[], settings: CommentSettings): Promise<void> {
  const port = mtprotoComments(sets.hashOfCollection(collectionId));
  const channels = new Map<string, ChannelHandle | 'private' | 'channel_gone' | 'error'>();
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const set = sets.commentSetView(setId)!;
  const toRead = set.posts.filter((p) => p.state === 'not_reached');
  const progress = { posts: set.posts.length, done: set.posts.length - toRead.length, read: 0 };
  let remaining = settings.total;
  const stopIfAsked = () => {
    if (ledger.cancelRequested()) throw new Cancelled();
  };

  for (const { postId } of toRead) {
    stopIfAsked();
    if (remaining <= 0) sets.setPostState(setId, postId, 'left_out');
    else {
      const post = byId.get(postId)!;
      const channel = await channelOf(port, channels, post);
      if (typeof channel === 'string') sets.setPostState(setId, postId, channel);
      else {
        const read = await readPost({ port, setId, collectionId, postId, channel, post, perPost: settings.perPost, remaining, stopIfAsked });
        remaining -= read;
        progress.read += read;
        ledger.event('log', 'info', `Post ${progress.done + 1} of ${progress.posts}: ${read} comments read`);
      }
    }
    progress.done++;
    ledger.commentsFetched({ ...progress });
    ledger.checkpoint();
  }
}

/** The channel of a post, found once for each channel; a string says why its posts are not read. */
async function channelOf(
  port: CommentsPort,
  channels: Map<string, ChannelHandle | 'private' | 'channel_gone' | 'error'>,
  post: sets.PostToRead,
): Promise<ChannelHandle | 'private' | 'channel_gone' | 'error'> {
  const known = channels.get(post.channelTgId);
  if (known) return known;
  let found: ChannelHandle | 'private' | 'channel_gone' | 'error' = 'channel_gone';
  if (post.username) {
    try {
      const channel = await port.findChannel(post.username);
      // A public name can belong to another channel by now.
      if (channel.tgId === post.channelTgId) found = channel;
    } catch (err) {
      const state = stateOfFailure(err, post);
      // Only finding a channel is asked here, so nothing says that a post was closed.
      found = state === 'closed' || state === 'none' ? 'error' : state;
    }
  }
  channels.set(post.channelTgId, found);
  return found;
}

/** Where a failure leaves one post; a fatal one is thrown on. */
function stateOfFailure(err: unknown, post: sets.PostToRead): 'closed' | 'none' | 'private' | 'channel_gone' | 'error' {
  if (!(err instanceof CommentsError) || FATAL[err.kind]) throw err;
  switch (err.kind) {
    case 'no_thread':
      // Telegram doesn't say why; the number the post had when it was read tells the two apart.
      return typeof post.comments === 'number' && post.comments > 0 ? 'closed' : 'none';
    case 'private':
      return 'private';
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
}): Promise<number> {
  const { port, setId, collectionId, postId, channel, post } = job;
  const asked = Math.min(typeof post.comments === 'number' ? post.comments : job.perPost, job.perPost);
  const want = Math.min(asked, job.remaining);
  const cut = asked > job.remaining;
  let read = 0;
  let offsetId = 0;
  for (;;) {
    job.stopIfAsked();
    let block;
    try {
      block = await port.readBlock(channel, post.msgId, { offsetId, addOffset: 0, limit: Math.min(100, want - read) });
    } catch (err) {
      sets.setPostState(setId, postId, stateOfFailure(err, post));
      return read;
    }
    const comments = block.comments.slice(0, want - read);
    // The next page begins after the oldest message of this one, comment or not.
    const stuck = block.lastId !== null && offsetId !== 0 && block.lastId >= offsetId;
    const done = read + comments.length >= want || block.lastId === null || stuck;
    const empty = done && block.count === 0 && read === 0 && comments.length === 0;
    read += sets.saveBlock(setId, collectionId, postId, {
      comments,
      total: block.count,
      state: !done ? 'reading' : empty ? 'none' : 'read',
      cut,
    });
    if (done) return read;
    offsetId = block.lastId!;
  }
}
