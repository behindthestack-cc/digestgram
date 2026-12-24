// The routes of the comments: starting a fetch for a selection, and reading what was fetched.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { candidates, commentPage, commentSetsOfSelection, commentSetView, keptPosts } from '../db/comments.js';
import { estimate } from '../comments/estimate.js';
import { startCommentFetch } from '../comments/job.js';
import type { CommentChoice, CommentSetsOfSelection } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const count = (what: string) => z.number(`${what} is a whole number.`).int(`${what} is a whole number.`).min(1, `${what} is at least 1.`);

const startBody = z
  .looseObject({
    choose: z.enum(['spread', 'newest', 'most'], 'Choose spread, newest or most.').default('spread'),
    share: count('The share').max(100, 'A share is at most 100 per cent.').nullable().default(null),
    posts: z.enum(['all', 'most', 'marked']).default('all'),
    most: count('The number of posts').optional(),
    marked: z.array(z.number().int()).optional(),
    perPost: count('The limit per post').optional(),
    total: count('The limit for the whole fetch').optional(),
  })
  .refine((b) => b.posts !== 'most' || b.most !== undefined, 'How many posts with the most comments?')
  .refine((b) => b.posts !== 'marked' || (b.marked?.length ?? 0) > 0, 'Mark at least one post.');

/** The settings of a request, with the defaults filled in, or why they are no settings. */
function choiceOf(body: unknown): CommentChoice | string {
  const parsed = startBody.safeParse(body ?? {});
  if (!parsed.success) return parsed.error.issues[0]!.message;
  const defaults = getConfig().comments;
  return { ...parsed.data, perPost: parsed.data.perPost ?? defaults.perPost, total: parsed.data.total ?? defaults.total };
}

export function registerComments(app: FastifyInstance): void {
  app.post('/api/selections/:id/comments', async (req, reply) => {
    const choice = choiceOf(req.body);
    if (typeof choice === 'string') return fail(reply, choice);
    const res = await startCommentFetch((req.params as { id: Id }).id, choice);
    if (!res.ok) return fail(reply, res.error, res.status);
    return reply.code(202).send({ runId: res.runId, commentSetId: res.commentSetId });
  });

  /** What a fetch with these settings would take. Nothing is asked of Telegram. */
  app.post('/api/selections/:id/comments/estimate', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    const choice = choiceOf(req.body);
    if (typeof choice === 'string') return fail(reply, choice);
    return reply.send(estimate(keptPosts(id), choice, getConfig().telegram.maxRequestsPerSecond));
  });

  app.get('/api/selections/:id/comments', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    const answer: CommentSetsOfSelection = { sets: commentSetsOfSelection(id), defaults: getConfig().comments };
    return reply.send(answer);
  });

  /** The posts that can be marked for a fetch. */
  app.get('/api/selections/:id/comments/posts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    return reply.send({ posts: candidates(id) });
  });

  app.get('/api/comments/:id', async (req, reply) => {
    const set = commentSetView((req.params as { id: Id }).id);
    if (!set) return fail(reply, 'Comment set not found.', 404);
    return reply.send({ set });
  });

  app.get('/api/comments/:id/posts/:postId', async (req, reply) => {
    const { id, postId } = req.params as { id: Id; postId: string };
    const before = (req.query as { before?: string }).before;
    const from = before === undefined ? null : Number(before);
    if (from !== null && !Number.isSafeInteger(from)) return fail(reply, 'before is a comment id.');
    const page = commentPage(id, Number(postId), from);
    if (!page) return fail(reply, 'This comment set has no such post.', 404);
    return reply.send(page);
  });
}
