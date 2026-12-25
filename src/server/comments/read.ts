// Reading one post's comments: the requests the planner names are sent, and what each answer adds is
// stored.

import * as sets from '../db/comments.js';
import type { CommentWay } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { capOf, reading, requestsFor, type Limits } from './plan.js';
import type { ChannelHandle, CommentBlock, CommentsPort } from './port.js';
import { stateOfFailure } from './stops.js';

/** Returns how many comments were chosen and stored. */
export async function readPost(job: {
  port: CommentsPort;
  setId: Id;
  collectionId: Id;
  postId: number;
  channel: ChannelHandle;
  post: sets.PostToRead;
  /** What the walk or the count said. */
  number: number;
  way: CommentWay;
  limits: Limits;
  stopIfAsked: () => void;
  /** Told after every answer, with the comments it added. */
  onRead: (comments: number) => void;
}): Promise<number> {
  const { port, setId, collectionId, postId, channel, post, number, way, limits } = job;
  const planned = reading(way, number, limits);
  let requests = 0;
  let stored = 0;
  let taken = false;

  const save = () => {
    const { chosen, context, count, pool, whole, done } = planned.result();
    const added = sets.savePost(setId, collectionId, postId, {
      chosen,
      context,
      total: count,
      pool,
      whole,
      state: !done ? 'reading' : count === 0 && chosen.length === 0 ? 'none' : 'read',
      // Whether the limit for the whole fetch took something that the limits of the post allowed.
      cut: limits.remaining < capOf(count, { ...limits, remaining: Infinity }),
    });
    stored += added;
    job.onRead(added);
  };
  const countExtra = () => {
    const extra = requests - requestsFor(way, number, limits).length;
    if (extra > 0) sets.addExtraRequests(setId, extra);
  };
  /** What there is when the post can't be read on. */
  const stopHere = () => {
    planned.finish();
    if (taken) save();
    countExtra();
  };

  for (let window = planned.next(); window; window = planned.next()) {
    let block: CommentBlock;
    try {
      job.stopIfAsked();
      // Counted when it is sent, so also one that fails is.
      requests++;
      block = await port.readBlock(channel, post.msgId, window);
    } catch (err) {
      stopHere();
      const state = stateOfFailure(err);
      // Telegram doesn't say why there is no thread; that the post had comments tells the two reasons apart.
      sets.setPostState(setId, postId, state !== 'no_thread' ? state : stored > 0 || number > 0 ? 'closed' : 'none');
      return stored;
    }
    planned.take(block);
    taken = true;
    save();
  }
  planned.finish();
  save();
  countExtra();
  return stored;
}
