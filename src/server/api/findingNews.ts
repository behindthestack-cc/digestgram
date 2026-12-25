// The route that says what is new in the findings of a repeated analysis (#164).

import type { FastifyInstance } from 'fastify';
import { changeCost, startChangeAnswer, storedChangeAnswers } from '../findingNews/answer.js';
import { newsOf } from '../findingNews/compare.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerFindingNews(app: FastifyInstance): void {
  app.get('/api/analyses/:id/news', async (req, reply) => {
    const { since } = req.query as { since?: string };
    const result = await newsOf((req.params as { id: Id }).id, since);
    if (!result.ok) return fail(reply, result.error, result.status);
    return reply.send({ news: result.news?.view ?? null, answers: storedChangeAnswers((req.params as { id: Id }).id) });
  });

  app.get('/api/analyses/:id/news/answer', async (req, reply) => {
    const { since } = req.query as { since?: string };
    const cost = await changeCost((req.params as { id: Id }).id, since);
    if (!cost.ok) return fail(reply, cost.error, cost.status);
    const { ok: _, ...shown } = cost;
    return reply.send(shown);
  });

  app.post('/api/analyses/:id/news/answer', async (req, reply) => {
    const { since } = (req.body ?? {}) as { since?: unknown };
    const started = await startChangeAnswer((req.params as { id: Id }).id, typeof since === 'string' ? since : undefined);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId });
  });
}
