// The routes of the collections: a project's, one, and its posts.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { collectionDetail, collectionExists, projectCollections } from '../db/overview.js';
import { postPage } from '../db/postPages.js';
import type { Id } from '../../shared/types.js';
import { parsePostQuery } from '../http/postFilter.js';
import { fail } from '../http/fail.js';

export function registerCollections(app: FastifyInstance): void {
  app.get('/api/projects/:id/collections', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.getProject(id)) return fail(reply, 'Project not found.', 404);
    return reply.send(projectCollections(id));
  });

  app.get('/api/collections/:id', async (req, reply) => {
    const collection = collectionDetail((req.params as { id: Id }).id);
    if (!collection) return fail(reply, 'Collection not found.', 404);
    return reply.send({ collection });
  });

  app.get('/api/collections/:id/posts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!collectionExists(id)) return fail(reply, 'Collection not found.', 404);
    const q = parsePostQuery(req.query as Record<string, unknown>, 'collection');
    if (!q.ok) return fail(reply, q.error);
    return reply.send(postPage({ collectionId: id }, q.filter, q));
  });
}
