// The routes of the judgement of comments: what it costs, and asking for it.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { commentSetRecord } from '../db/comments.js';
import { costOfFetch, costOfSet } from '../comments/cost.js';
import { startJudging } from '../comments/judge.js';
import type { Id } from '../../shared/types.js';
import { choiceOf, startBody } from './comments.js';
import { fail } from './shared.js';

export function registerCommentJudging(app: FastifyInstance): void {
  /** Before a fetch: what judging what it reads will cost. */
  app.post('/api/selections/:id/comments/cost', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    return reply.send(await costOfFetch(id, choiceOf(body.data)));
  });

  app.get('/api/comments/:id/judgement', async (req, reply) => {
    const set = commentSetRecord((req.params as { id: Id }).id);
    if (!set) return fail(reply, 'Comment set not found.', 404);
    return reply.send(await costOfSet(set.id, set.collectionId));
  });

  app.post('/api/comments/:id/judgement', async (req, reply) => {
    const res = startJudging((req.params as { id: Id }).id);
    if (!res.ok) return fail(reply, res.error, res.status);
    return reply.code(202).send({ runId: res.runId });
  });
}
