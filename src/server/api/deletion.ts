// The routes that delete collections and selections: what would go, and the deletion itself.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { deletePart, deletionOf, type DeleteResult } from '../db/deletion.js';
import { inUseWords, type DeletableKind } from '../../shared/deletion.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const WORDS = { collection: 'Collection', selection: 'Selection', analysis: 'Analysis' } as const;
const PATHS = { collection: 'collections', selection: 'selections', analysis: 'analyses' } as const;

/** Says why nothing was deleted, with the list as it is now. `what` is the word for it, such as "Project". */
export function refuseDeletion(reply: FastifyReply, what: string, result: Extract<DeleteResult, { ok: false }>): FastifyReply {
  if (result.reason === 'gone') return fail(reply, `${what} not found.`, 404);
  const { list, token, inUse } = result;
  const error = inUse
    ? inUseWords(inUse)
    : 'What goes with it has changed since you opened this. Nothing was deleted; look at the list again.';
  return reply.code(409).send({ error, list, token, inUse });
}

export function registerDeletion(app: FastifyInstance): void {
  for (const kind of ['collection', 'selection', 'analysis'] as const) {
    app.get(`/api/${PATHS[kind]}/:id/deletion`, async (req, reply) => {
      const deletion = deletionOf(kind, (req.params as { id: Id }).id);
      if (!deletion) return fail(reply, `${WORDS[kind]} not found.`, 404);
      return reply.send(deletion);
    });

    app.delete(`/api/${PATHS[kind]}/:id`, async (req, reply) => {
      const token = (req.body as { token?: unknown } | undefined)?.token;
      if (typeof token !== 'string') return fail(reply, 'Ask for the list of what goes first, and send its token.');
      const result = deletePart(kind, (req.params as { id: Id }).id, token);
      if (result.ok) return reply.send({ deleted: result.deleted });
      return refuseDeletion(reply, WORDS[kind], result);
    });
  }
}
