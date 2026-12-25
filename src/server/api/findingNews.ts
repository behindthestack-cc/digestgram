// The route that says what is new in the findings of a repeated analysis (#164).

import type { FastifyInstance } from 'fastify';
import { newsOf } from '../findingNews/compare.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerFindingNews(app: FastifyInstance): void {
  app.get('/api/analyses/:id/news', async (req, reply) => {
    const { since } = req.query as { since?: string };
    const result = await newsOf((req.params as { id: Id }).id, since);
    if (!result.ok) return fail(reply, result.error, result.status);
    return reply.send({ news: result.news?.view ?? null });
  });
}
