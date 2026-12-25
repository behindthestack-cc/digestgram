// The routes of the judgement of comments: what it costs, and asking for it.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { commentSetRecord } from '../db/comments.js';
import { costOfFetch, costOfSet } from '../comments/cost.js';
import { addQuestion, questionToAdd, startJudging } from '../comments/judge.js';
import type { Id } from '../../shared/types.js';
import { choiceOf, questionBody, startBody } from './comments.js';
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

  /** Before a question is added to a set: what asking it will cost. */
  app.post('/api/comments/:id/questions/cost', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const body = questionBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const checked = questionToAdd(id, body.data);
    if (!checked.ok) return fail(reply, checked.error, checked.status);
    const set = commentSetRecord(id)!;
    return reply.send(await costOfSet(id, set.collectionId, { only: ['new'], extra: { ...checked.question, id: 'new' } }));
  });

  app.post('/api/comments/:id/questions', async (req, reply) => {
    const body = questionBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const res = addQuestion((req.params as { id: Id }).id, body.data);
    if (!res.ok) return fail(reply, res.error, res.status);
    return reply.code(202).send({ runId: res.runId });
  });
}
