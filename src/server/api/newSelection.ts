// The routes of a new selection, made from the one named: its preview and its start.

import { FROM_CHANGES_HAS_NO_CRITERIA } from '../../shared/changes.js';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import * as db from '../db.js';
import { jevPrice, type Price } from '../selections/estimate.js';
import { previewSelection } from '../selections/preview.js';
import { startSelectionJob } from '../selections/job.js';
import { parseSettings } from '../selections/requestedSettings.js';
import { readSource, type Source } from '../selections/source.js';
import { MOVABLE } from '../../shared/newSelection.js';
import { sameQuestion, sameSetting, type SelectionSettings } from '../../shared/selectionSettings.js';
import { SlowPattern } from '../selections/prefiltering.js';
import type { Id } from '../../shared/types.js';
import { nameField } from '../http/nameField.js';
import { COMBINED_HAS_NO_CRITERIA } from '../../shared/combine.js';
import { CHOSEN_HAS_NO_THRESHOLDS, changesOf, combinationOf, fromFindingsOf } from '../../shared/madeFrom.js';
import { fail } from '../http/fail.js';
import { madeForSchema, saveMadeFor } from '../questions/madeFor.js';

const askAgain = z.boolean().optional();
const apply = z.boolean().optional();
const previewBody = z.looseObject({ moved: z.enum(MOVABLE).default('relevanceThreshold'), askAgain, apply });
const startBody = z.looseObject({
  name: nameField.optional(),
  askAgain,
  apply,
  madeFor: madeForSchema.optional(),
  /** How many posts the user was told Jev would be asked about. */
  shownPosts: z.number().int().min(0).optional(),
});

export function registerNewSelection(app: FastifyInstance): void {
  /**
   * The selection of the request, the settings it asks for and the price of asking Jev; undefined
   * once the failure is answered.
   */
  async function read(
    id: Id,
    changes: object,
    again: boolean | undefined,
    applied: boolean | undefined,
    reply: FastifyReply,
  ): Promise<{ source: Source; settings: SelectionSettings; price: Price | null } | undefined> {
    const source = readSource(id);
    if (!source) return void fail(reply, 'Selection not found.', 404);
    if (fromFindingsOf(source.snapshot)) return void fail(reply, CHOSEN_HAS_NO_THRESHOLDS);
    if (combinationOf(source.snapshot)) return void fail(reply, COMBINED_HAS_NO_CRITERIA);
    if (changesOf(source.snapshot)) return void fail(reply, FROM_CHANGES_HAS_NO_CRITERIA);
    const parsed = parseSettings(changes, source.start.settings);
    if (!parsed.ok) return void fail(reply, parsed.error);
    const price = await priceFor(source, parsed.settings, again);
    // It may have been deleted while the price was looked up.
    if (db.selectionStatus(id) === null) return void fail(reply, 'Selection not found.', 404);
    if (applied) source.apply = true;
    return { source, settings: parsed.settings, price };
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
      return fail(reply, `Advert pattern ${where} takes too long on these posts, so it can’t be used. Simplify it or remove it.`);
    }
  }

  app.post('/api/selections/:id/preview', async (req, reply) => {
    const body = previewBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { moved, askAgain, apply: applied, ...changes } = body.data;
    const asked = await read((req.params as { id: Id }).id, changes, askAgain, applied, reply);
    if (!asked) return reply;
    const { source, settings, price } = asked;
    return guarded(reply, changes, () => reply.send({ preview: previewSelection(source, settings, moved, { askAgain, price }) }));
  });

  app.post('/api/selections/:id/selections', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { name, askAgain, shownPosts, apply: applied, madeFor, ...changes } = body.data;
    const { id } = req.params as { id: Id };
    const asked = await read(id, changes, askAgain, applied, reply);
    if (!asked) return reply;
    return guarded(reply, changes, () => {
      const started = startSelectionJob(id, asked.settings, { name, askAgain, price: asked.price, shownPosts, apply: applied });
      if (!started.ok) return fail(reply, started.error, started.costsMore ? 409 : 400);
      if (madeFor) saveMadeFor(started.selectionId, id, madeFor);
      return reply.code(202).send({ runId: started.runId, selectionId: started.selectionId });
    });
  });
}
