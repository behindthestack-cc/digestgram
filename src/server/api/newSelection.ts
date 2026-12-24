// The routes of a new selection, made from the one named: its preview and its start.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { jevPrice } from '../selections/estimate.js';
import { previewSelection } from '../selections/preview.js';
import { startSelectionJob } from '../selections/job.js';
import { readSource, type Source } from '../selections/source.js';
import { MOVABLE } from '../../shared/newSelection.js';
import { parseSettings, sameQuestion, sameSetting, type SelectionSettings } from '../../shared/selectionSettings.js';
import { SlowPattern } from '../selections/prefiltering.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const askAgain = z.boolean().optional();
const previewBody = z.looseObject({ moved: z.enum(MOVABLE).default('relevanceThreshold'), askAgain });
const startBody = z.looseObject({ name: z.string().trim().max(120).optional(), askAgain });

export function registerNewSelection(app: FastifyInstance): void {
  /** The selection of the request and the settings it asks for; undefined once the failure is answered. */
  function read(id: Id, changes: object, reply: FastifyReply): { source: Source; settings: SelectionSettings } | undefined {
    const source = readSource(id);
    if (!source) return void fail(reply, 'Selection not found.', 404);
    const parsed = parseSettings(changes, source.start.settings);
    if (!parsed.ok) return void fail(reply, parsed.error);
    return { source, settings: parsed.settings };
  }

  /** The model's price, looked up only when Jev would be asked: moving a threshold needs no network. */
  const priceFor = (source: Source, settings: SelectionSettings, again: boolean | undefined) =>
    again || !sameQuestion(source.start.settings, settings) || !sameSetting('prefilter', source.start.settings, settings)
      ? jevPrice(settings.model)
      : null;

  /** Runs `work`; an advert pattern that takes too long is named with its line in the form. */
  async function guarded(reply: FastifyReply, body: object, work: () => FastifyReply): Promise<FastifyReply> {
    try {
      return work();
    } catch (err) {
      if (!(err instanceof SlowPattern)) throw err;
      const lines = (body as { prefilter?: { adPatterns?: string[] } }).prefilter?.adPatterns ?? [];
      const line = lines.indexOf(err.pattern) + 1;
      const where = line > 0 ? `on line ${line}` : `“${err.pattern}”`;
      return fail(reply, `Advertising pattern ${where} takes too long on these posts, so it can’t be used. Simplify it or remove it.`);
    }
  }

  app.post('/api/selections/:id/preview', async (req, reply) => {
    const body = previewBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { moved, askAgain, ...changes } = body.data;
    const asked = read((req.params as { id: Id }).id, changes, reply);
    if (!asked) return reply;
    const price = await priceFor(asked.source, asked.settings, askAgain);
    return guarded(reply, changes, () => reply.send({ preview: previewSelection(asked.source, asked.settings, moved, { askAgain, price }) }));
  });

  app.post('/api/selections/:id/selections', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { name, askAgain, ...changes } = body.data;
    const { id } = req.params as { id: Id };
    const asked = read(id, changes, reply);
    if (!asked) return reply;
    const price = await priceFor(asked.source, asked.settings, askAgain);
    return guarded(reply, changes, () => {
      const started = startSelectionJob(id, asked.settings, { name, askAgain, price });
      if (!started.ok) return fail(reply, started.error);
      return reply.code(202).send({ runId: started.runId, selectionId: started.selectionId });
    });
  });
}
