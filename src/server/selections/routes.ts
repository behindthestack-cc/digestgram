// The routes of the selections: one, and its posts.

import type { FastifyInstance } from 'fastify';
import { selectionDetail, selectionExists } from '../db/overview.js';
import { postPage } from '../db/postPages.js';
import type { Id } from '../../shared/types.js';
import { parsePostQuery } from '../http/postFilter.js';
import { fail } from '../http/fail.js';

export function registerSelections(app: FastifyInstance): void {
  app.get('/api/selections/:id', async (req, reply) => {
    const selection = selectionDetail((req.params as { id: Id }).id);
    if (!selection) return fail(reply, 'Selection not found.', 404);
    return reply.send({ selection });
  });

  app.get('/api/selections/:id/posts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    const q = parsePostQuery(req.query as Record<string, unknown>, 'selection');
    if (!q.ok) return fail(reply, q.error);
    return reply.send(postPage({ selectionId: id }, q.filter, q));
  });
}
