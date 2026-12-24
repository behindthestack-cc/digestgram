// The routes of a new selection, made from the one named: its preview and its start.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { previewSelection } from '../selections/preview.js';
import { startSelectionJob } from '../selections/job.js';
import { readSource, type Source } from '../selections/source.js';
import { MOVABLE } from '../../shared/newSelection.js';
import { parseSettings, type SelectionSettings } from '../../shared/selectionSettings.js';
import { MAX_NAME_LENGTH } from '../../shared/names.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const previewBody = z.looseObject({ moved: z.enum(MOVABLE).default('relevanceThreshold') });
const startBody = z.looseObject({ name: z.string().trim().max(MAX_NAME_LENGTH).optional() });

export function registerNewSelection(app: FastifyInstance): void {
  /** The selection of the request and the settings it asks for; undefined once the failure is answered. */
  function read(id: Id, changes: object, reply: FastifyReply): { source: Source; settings: SelectionSettings } | undefined {
    const source = readSource(id);
    if (!source) return void fail(reply, 'Selection not found.', 404);
    const parsed = parseSettings(changes, source.start.settings);
    if (!parsed.ok) return void fail(reply, parsed.error);
    return { source, settings: parsed.settings };
  }

  app.post('/api/selections/:id/preview', async (req, reply) => {
    const body = previewBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { moved, ...changes } = body.data;
    const asked = read((req.params as { id: Id }).id, changes, reply);
    if (!asked) return reply;
    return reply.send({ preview: previewSelection(asked.source, asked.settings, moved) });
  });

  app.post('/api/selections/:id/selections', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { name, ...changes } = body.data;
    const { id } = req.params as { id: Id };
    const asked = read(id, changes, reply);
    if (!asked) return reply;
    const started = startSelectionJob(id, asked.settings, name);
    if (!started.ok) return fail(reply, started.error);
    return reply.code(202).send({ runId: started.runId, selectionId: started.selectionId });
  });
}
