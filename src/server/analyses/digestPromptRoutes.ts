// The routes of what a digest is written with and what each length of it costs (#112), for a project
// and for one of its selections.

import { modelOf, onClaude } from '../models/roles.js';
import { digestModels } from '../pipeline/digestLimits.js';
import type { FastifyInstance } from 'fastify';
import { shapeOfSelection } from './job.js';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { DIGEST_WORDING } from '../pipeline/digest.js';
import { digestCost, digestPrices, writerCost } from '../pipeline/digestEstimate.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { writerRoom } from '../pipeline/digestLimits.js';
import { DIGEST_WRITER_INSTRUCTIONS, ownInstructions } from '../pipeline/digestPrompt.js';
import { writerFixed } from '../pipeline/writer.js';
import { DEFAULT_LENGTH, DIGEST_LENGTHS, DIGEST_LENGTH_IDS, type DigestLength, type DigestPromptView, type LengthChoice } from '../../shared/digestLength.js';
import type { CostRange } from '../../shared/questionForm.js';
import type { Id, Project } from '../../shared/types.js';
import { fail } from '../http/fail.js';

/** The tokens a digest of any length needs at the least, thinking included. */
const NEEDS = 16_000;

async function view(project: Project, costOf: (length: DigestLength, room: number) => CostRange): Promise<DigestPromptView> {
  const cfg = getConfig();
  const writer = modelOf('writer', cfg);
  const modelMax = await mostOutputOf(writer);
  const needs = (length: DigestLength) => DIGEST_LENGTHS[length].room ?? NEEDS;
  const choices = DIGEST_LENGTH_IDS.map((length, i): LengthChoice => {
    const choice = { length, ...costOf(length, writerRoom(cfg, length, modelMax)) };
    if (modelMax === undefined || modelMax >= Math.min(needs(length), writerRoom(cfg, length))) return choice;
    const shorterFits = DIGEST_LENGTH_IDS.slice(0, i).some((shorter) => modelMax >= needs(shorter));
    const warning =
      `${writer} writes at most ${modelMax.toLocaleString('en-US')} tokens, thinking included, and this digest may need ` +
      `${needs(length).toLocaleString('en-US')}: it may be cut off and fail. Choose ${shorterFits ? 'a shorter one or ' : ''}another writer model.`;
    return { ...choice, warning };
  });
  const language = project.settings.language || cfg.digest.language;
  return {
    length: project.settings.digestLength ?? DEFAULT_LENGTH,
    choices,
    original: DIGEST_WRITER_INSTRUCTIONS,
    own: ownInstructions(project.settings.digestInstructions),
    ...(onClaude() ? { subscription: true as const } : {}),
    fixed: writerFixed(language === 'auto' ? 'the language of the posts' : language),
    wording: DIGEST_WORDING,
  };
}

export function registerDigestPrompt(app: FastifyInstance): void {
  app.get('/api/projects/:id/digest-prompt', async (req, reply) => {
    const project = db.getProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Project not found.', 404);
    const cfg = getConfig();
    const prices = await digestPrices(digestModels(cfg));
    const own = ownInstructions(project.settings.digestInstructions);
    return reply.send(await view(project, (length, room) => writerCost(cfg, prices, length, own, room)));
  });

  app.get('/api/selections/:id/digest-prompt', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const selection = db.selectionRecord(id);
    if (!selection) return fail(reply, 'Selection not found.', 404);
    const project = db.getProject(selection.projectId);
    if (!project) return fail(reply, 'Project not found.', 404);
    const cfg = getConfig();
    const prices = await digestPrices(digestModels(cfg));
    const posts = db.listPosts(id, { stage: 'jev' });
    return reply.send(
      await view(project, (length, room) => {
        const shape = shapeOfSelection(id, selection, project, length);
        return digestCost(cfg, prices, { snapshot: shape.snapshot, length, instructions: shape.writerInstructions, room, posts });
      }),
    );
  });
}
