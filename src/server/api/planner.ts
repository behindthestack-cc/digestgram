// The planner routes.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config.js';
import { InterviewRequestError, runInterviewRound, EditedSummarySchema } from '../interview.js';
import { lookupBubble, suggestSeeds } from '../planner.js';
import { interviewAnswerSchema, seedSchema } from '../projects.js';
import { writeSample } from '../sample.js';
import { lookbackHoursSchema } from '../pipeline/lookback.js';
import { suggestWalkTopic } from '../walkTopicSuggestion.js';
import { QUESTION_TARGETS } from '../../shared/types.js';
import { isSilent } from '../../shared/silentChannel.js';
import { fail } from '../http/fail.js';

/** The latest second a Date can hold. A later one would throw in the ranking request and cost the ranking. */
const LAST_DATE_UNIX = 8.64e12;

/** A Telegram channel candidate as the planner endpoints receive it. */
const candidateSchema = z.object({
  tgId: z.string(),
  username: z.string().nullable(),
  title: z.string(),
  participants: z.number().nullable(),
  verified: z.boolean().default(false),
  about: z.string().nullable().optional(),
  // Null also for a page that has been open since before it was sent.
  lastPost: z.union([z.number().int().positive().max(LAST_DATE_UNIX), z.literal('none'), z.null()]).default(null),
});

/** A channel the lookup read, as the page sends it back. Whether it is silent is never taken from the page. */
const lookupChannelSchema = candidateSchema.extend({ excerpts: z.array(z.string()).default([]) }).transform((c) => {
  const now = Math.floor(Date.now() / 1000);
  return { ...c, silent: isSilent(c.lastPost, now - getConfig().crawl.lookbackHours * 3600, now) };
});

export function registerPlanner(app: FastifyInstance): void {
  // ---------------------------------------------------------------- planner
  app.post('/api/planner/lookup', async (req, reply) => {
    const parsed = z.object({ description: z.string().trim().min(10) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Describe the bubble in at least a sentence.');
    try {
      return reply.send(await lookupBubble(parsed.data.description));
    } catch (err) {
      return fail(reply, err);
    }
  });

  const lookupSchema = z.object({
    keywords: z.array(z.string()).default([]),
    factSheet: z.string().default(''),
    sources: z.array(z.object({ url: z.string(), title: z.string(), content: z.string() })).default([]),
    channels: z.array(lookupChannelSchema).default([]),
    searchCount: z.number().default(0),
    costUsd: z.number().default(0),
    warnings: z.array(z.string()).default([]),
    model: z.string().nullable().default(null),
  });

  const RoundBody = z.object({
    description: z.string().trim().min(10),
    lookup: lookupSchema,
    rounds: z
      .array(
        z.object({
          questions: z.array(
            z.object({
              id: z.string(),
              question: z.string(),
              why: z.string().optional(),
              kind: z.enum(['text', 'choice', 'multi']),
              options: z.array(z.string()).optional(),
              placeholder: z.string().optional(),
              recommended: z.string().default(''),
              target: z.enum(QUESTION_TARGETS),
            }),
          ),
          answers: z.array(interviewAnswerSchema),
          note: z.string().default(''),
          correction: z.string().optional(),
        }),
      )
      .max(8),
    action: z.enum(['next', 'good_enough', 'correct']),
    correction: z.string().optional(),
    summary: EditedSummarySchema.optional(),
  });

  app.post('/api/planner/round', async (req, reply) => {
    const parsed = RoundBody.safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid interview request.');
    try {
      return reply.send(await runInterviewRound(parsed.data));
    } catch (err) {
      return fail(reply, err, err instanceof InterviewRequestError ? 400 : 502);
    }
  });

  const WalkTopicBody = z.object({ description: z.string().trim().min(10), lookup: lookupSchema, summary: EditedSummarySchema });

  app.post('/api/planner/walk-topic', async (req, reply) => {
    const parsed = WalkTopicBody.safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid walk topic request.');
    return reply.send(await suggestWalkTopic(parsed.data));
  });

  app.post('/api/planner/seeds', async (req, reply) => {
    const parsed = z
      .object({
        description: z.string().default(''),
        topicStatement: z.string().default(''),
        coverage: z.array(z.string()).optional(),
        channels: z.array(candidateSchema).optional(),
        keywords: z.array(z.string()).default([]),
        limit: z.number().int().min(1).max(40).optional(),
        lookbackHours: lookbackHoursSchema.optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid seed request.');
    try {
      return reply.send(await suggestSeeds(parsed.data));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/planner/sample', async (req, reply) => {
    const parsed = z
      .object({
        brief: z.object({
          description: z.string().default(''),
          topicStatement: z.string().default(''),
          coverage: z.array(z.string()).optional(),
          sections: z.array(z.string()).optional(),
          filterRules: z.array(z.string()).optional(),
          exclusions: z.array(z.string()).optional(),
          sourceNote: z.string().optional(),
        }),
        seeds: z.array(seedSchema).min(1),
        language: z.string().default('auto'),
        reasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid sample request.');
    try {
      return reply.send(await writeSample({ ...parsed.data, brief: { answers: [], keywords: [], ...parsed.data.brief } }));
    } catch (err) {
      return fail(reply, err, 502);
    }
  });
}
