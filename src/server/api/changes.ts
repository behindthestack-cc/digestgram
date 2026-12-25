// The routes that say what changed between two collections of a line (#163).

import type { FastifyInstance } from 'fastify';
import { compareCollections } from '../changes/compare.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerChanges(app: FastifyInstance): void {
  app.get('/api/changes/:a/:b', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const result = await compareCollections(a, b);
    return result.ok ? reply.send({ changes: result.compared.changes }) : fail(reply, result.error, result.status);
  });
}
