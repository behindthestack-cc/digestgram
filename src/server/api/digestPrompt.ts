// The routes of what a digest is written with and what each length of it costs (#112), for a project
// and for one of its selections.

import type { FastifyInstance } from 'fastify';
import { shapeOfSelection } from '../analyses/job.js';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { DIGEST_WORDING } from '../pipeline/digest.js';
import { digestCost, digestPrices, writerCost } from '../pipeline/digestEstimate.js';
import { writerModelMax, writerRoom } from '../pipeline/digestLimits.js';
import { DIGEST_WRITER_INSTRUCTIONS, ownInstructions } from '../pipeline/digestPrompt.js';
import { writerFixed } from '../pipeline/writer.js';
import { DEFAULT_LENGTH, DIGEST_LENGTHS, DIGEST_LENGTH_IDS, type DigestLength, type DigestPromptView, type LengthChoice } from '../../shared/digestLength.js';
import type { CostRange } from '../../shared/questionForm.js';
import type { Id, Project } from '../../shared/types.js';
import { fail } from './shared.js';

/** The tokens a length needs at the least, thinking included, for its words to fit. */
const NEEDS = 16_000;

async function view(project: Project, costOf: (length: DigestLength, room: number) => CostRange): Promise<DigestPromptView> {
  const cfg = getConfig();
  const modelMax = await writerModelMax(cfg.llm.writerModel);
  const choices = DIGEST_LENGTH_IDS.map((length): LengthChoice => {
    const wanted = writerRoom(cfg, length);
    const room = writerRoom(cfg, length, modelMax);
    const tooSmall = modelMax !== null && modelMax < wanted && modelMax < Math.max(NEEDS, DIGEST_LENGTHS[length].room ?? 0);
    const warning = tooSmall
      ? `${cfg.llm.writerModel} writes at most ${modelMax.toLocaleString('en-US')} tokens, thinking included, and this digest may need ${wanted.toLocaleString('en-US')}: it may be cut off and fail. Choose a shorter one or another writer model.`
      : undefined;
    return { length, ...costOf(length, room), ...(warning ? { warning } : {}) };
  });
  const language = project.settings.language || cfg.digest.language;
  return {
    length: project.settings.digestLength ?? DEFAULT_LENGTH,
    choices,
    original: DIGEST_WRITER_INSTRUCTIONS,
    own: ownInstructions(project.settings.digestInstructions),
    fixed: writerFixed(language === 'auto' ? 'the language of the posts' : language),
    wording: DIGEST_WORDING,
  };
}

export function registerDigestPrompt(app: FastifyInstance): void {
  app.get('/api/projects/:id/digest-prompt', async (req, reply) => {
    const project = db.getProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Project not found.', 404);
    const cfg = getConfig();
    const prices = await digestPrices(cfg);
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
    const prices = await digestPrices(cfg);
    const posts = db.listPosts(id, { stage: 'jev' });
    return reply.send(
      await view(project, (length, room) => {
        const shape = shapeOfSelection(id, selection, project, length);
        return digestCost(cfg, prices, { snapshot: shape.snapshot, length, instructions: shape.writerInstructions, room, posts });
      }),
    );
  });
}
