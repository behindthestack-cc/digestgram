// The digest routes.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerDigests(app: FastifyInstance): void {
  // ---------------------------------------------------------------- digests
  app.get('/api/digests', async (req, reply) => {
    const projectId = (req.query as { projectId?: string }).projectId;
    return reply.send({ digests: db.listDigests(projectId) });
  });

  app.get('/api/digests/:id', async (req, reply) => {
    const digest = db.getDigest((req.params as { id: Id }).id);
    if (!digest) return fail(reply, 'Digest not found.', 404);
    return reply.send({ digest });
  });

  app.get('/api/digests/:id/html', async (req, reply) => {
    const digest = db.getDigest((req.params as { id: Id }).id);
    if (!digest) return fail(reply, 'Digest not found.', 404);
    return reply.type('text/html; charset=utf-8').send(digest.html);
  });

  app.delete('/api/digests/:id', async (req, reply) => {
    db.deleteDigest((req.params as { id: Id }).id);
    return reply.send({ ok: true });
  });
}
