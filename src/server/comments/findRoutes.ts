// The routes that help to find posts by their reaction (#123). None takes anything about a commenter.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { commentedPosts, commentExamples } from '../db/commentExamples.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerCommentFinding(app: FastifyInstance): void {
  app.get('/api/comments/:id/examples', async (req, reply) => {
    const { post } = req.query as { post?: string };
    const postId = post === undefined ? null : Number(post);
    if (postId !== null && !Number.isSafeInteger(postId)) return fail(reply, 'post is a post id.');
    const examples = commentExamples((req.params as { id: Id }).id, postId);
    if (!examples) return fail(reply, 'This comment set has no such post.', 404);
    return reply.send(examples);
  });

  app.get('/api/selections/:id/comments/read', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    return reply.send(commentedPosts(id));
  });
}
