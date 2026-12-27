// The routes that compare two selections of one collection.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { comparison } from '../db/compare.js';
import { postPage } from '../db/postPages.js';
import { selectionRecord } from '../db/selections.js';
import type { Id } from '../../shared/types.js';
import { parsePostQuery } from '../http/postFilter.js';
import { fail } from '../http/fail.js';

type Pair = { a: Id; b: Id };

/** The collection both selections are of; null after the reply said why they can't be compared. */
function commonCollection({ a, b }: Pair, reply: FastifyReply): Id | null {
  const one = selectionRecord(a)?.collectionId;
  const other = selectionRecord(b)?.collectionId;
  if (one === undefined || other === undefined) {
    fail(reply, 'Selection not found.', 404);
    return null;
  }
  if (one !== other) {
    fail(reply, 'These two selections are of different collections, so they filtered different posts and can\'t be compared.');
    return null;
  }
  return one;
}

export function registerCompare(app: FastifyInstance): void {
  app.get('/api/compare/:a/:b', async (req, reply) => {
    const pair = req.params as Pair;
    const collectionId = commonCollection(pair, reply);
    if (collectionId === null) return reply;
    return reply.send({ compare: comparison(collectionId, pair.a, pair.b) });
  });

  app.get('/api/compare/:a/:b/posts', async (req, reply) => {
    const pair = req.params as Pair;
    if (commonCollection(pair, reply) === null) return reply;
    const q = parsePostQuery(req.query as Record<string, unknown>, 'compare');
    if (!q.ok) return fail(reply, q.error);
    return reply.send(postPage({ compare: [pair.a, pair.b] }, q.filter, q));
  });
}
