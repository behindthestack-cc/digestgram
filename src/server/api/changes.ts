// The routes that say what changed between two collections of a line (#163).

import type { FastifyInstance } from 'fastify';
import { compareCollections, lineCollections } from '../changes/compare.js';
import { collectionCalled } from '../combined/sides.js';
import { collectionRow, readAtOf } from '../combine/read.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerChanges(app: FastifyInstance): void {
  /** The collections of its line that a collection can be compared with, the oldest first. */
  app.get('/api/collections/:id/changes', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const row = collectionRow(id);
    if (!row) return fail(reply, 'Collection not found.', 404);
    const named = (other: Id) => ({ id: other, name: collectionCalled(other), readAt: readAtOf(collectionRow(other)!).readAt });
    return reply.send({ projectId: row.projectId, self: named(id), collections: lineCollections(id).map(named) });
  });

  app.get('/api/changes/:a/:b', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const result = await compareCollections(a, b);
    return result.ok ? reply.send({ changes: result.compared.changes }) : fail(reply, result.error, result.status);
  });
}
