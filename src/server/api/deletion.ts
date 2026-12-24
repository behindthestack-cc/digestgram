// The routes that delete collections and selections: what would go, and the deletion itself.

import type { FastifyInstance } from 'fastify';
import { deletePart, deletionOf } from '../db/deletion.js';
import type { DeletableKind, UsingJob } from '../../shared/deletion.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const WORDS: Record<DeletableKind, string> = { collection: 'Collection', selection: 'Selection' };
const JOB_WORDS: Record<UsingJob['kind'], string> = {
  walk: 'A walk is using it.',
  selection: 'A job that makes a selection is using it.',
  digest: 'A job that writes a digest is using it.',
};

export function registerDeletion(app: FastifyInstance): void {
  for (const kind of ['collection', 'selection'] as const) {
    app.get(`/api/${kind}s/:id/deletion`, async (req, reply) => {
      const deletion = deletionOf(kind, (req.params as { id: Id }).id);
      if (!deletion) return fail(reply, `${WORDS[kind]} not found.`, 404);
      return reply.send(deletion);
    });

    app.delete(`/api/${kind}s/:id`, async (req, reply) => {
      const token = (req.body as { token?: unknown } | undefined)?.token;
      if (typeof token !== 'string') return fail(reply, 'Ask for the list of what goes first, and send its token.');
      const result = deletePart(kind, (req.params as { id: Id }).id, token);
      if (result.ok) return reply.send({ deleted: result.deleted });
      if (result.reason === 'gone') return fail(reply, `${WORDS[kind]} not found.`, 404);
      const error =
        result.reason === 'in_use'
          ? `${JOB_WORDS[result.inUse!.kind]} Wait until it is done, or cancel it, and delete then.`
          : 'What goes with it has changed since you opened this. Nothing was deleted; look at the list again.';
      return reply.code(409).send({ error, list: result.list, token: result.token, inUse: result.inUse });
    });
  }
}
