import { z } from 'zod';
import { QUESTION_TARGETS } from '../shared/types.js';
import type { Id, Project } from '../shared/types.js';
import { NOTHING } from '../shared/thenRun.js';
import { MAX_DIGEST_INSTRUCTIONS } from '../shared/digestLength.js';
import { lookbackHoursSchema } from './pipeline/lookback.js';
import { ownInstructions } from './pipeline/digestPrompt.js';
import { scopeSettingsSchema } from './scopeCheck/projectSettings.js';
import { walkTopicToSave } from '../shared/walkTopic.js';
import { NUMBER_SETTINGS, rangeSentence, type NumberSetting } from '../shared/projectLimits.js';
import { createProject, getProject, updateProject } from './db/projects.js';

// ------------------------------------------------------------------ schema

/** One recorded interview answer, as the create body, the interview round and the stored brief carry it. */
export const interviewAnswerSchema = z.object({
  questionId: z.string(),
  question: z.string(),
  answer: z.string(),
  round: z.number().int().min(1).optional(),
  how: z.enum(['recommended', 'own', 'doesnt_matter']).optional(),
  target: z.enum(QUESTION_TARGETS).optional(),
});

/** A seed channel as the create body and the sample carry it. */
export const seedSchema = z.object({
  tgId: z.string(),
  username: z.string().nullable(),
  title: z.string(),
  participants: z.number().nullable().default(null),
});

const typedNumber = (setting: NumberSetting) => {
  const { min, max } = NUMBER_SETTINGS[setting];
  return z.number().int(rangeSentence(setting, true)).min(min, rangeSentence(setting)).max(max, rangeSentence(setting));
};

/** The walk topic as a body sends it: null and an empty one both mean none. */
const walkTopicSchema = z
  .object({ topicStatement: z.string().max(4000), coverage: z.array(z.string().max(2000)).max(50).default([]) })
  .nullable()
  .transform(walkTopicToSave)
  .refine((t) => !t || t.topicStatement, 'Say what the walk topic is, or leave the whole walk topic empty.');

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  brief: z.object({
    description: z.string().default(''),
    answers: z.array(interviewAnswerSchema).default([]),
    keywords: z.array(z.string()).default([]),
    topicStatement: z.string().default(''),
    coverage: z.array(z.string()).optional(),
    sections: z.array(z.string()).optional(),
    filterRules: z.array(z.string()).optional(),
    sourceNote: z.string().optional(),
    roundNotes: z.array(z.string()).optional(),
    /** Legacy key, still accepted. */
    exclusions: z.array(z.string()).optional(),
  })
    // A body with neither filter rules nor exclusions still stores `exclusions: []`, as before #43; one with filter rules gets no legacy key.
    .transform((b) => (b.exclusions === undefined && b.filterRules === undefined ? { ...b, exclusions: [] } : b)),
  seeds: z.array(seedSchema).min(1, 'Pick at least one seed channel.'),
  settings: z.object({
    depth: z.number().int().min(0).max(4),
    lookbackHours: lookbackHoursSchema,
    postsPerChannel: typedNumber('postsPerChannel'),
    maxChannelsTotal: typedNumber('maxChannelsTotal'),
    maxSimilarPerChannel: typedNumber('maxSimilarPerChannel'),
    language: z.string().default('auto'),
    reasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).optional(),
    thenRun: z.string().min(1).max(80).optional(),
    digestLength: z.enum(['short', 'medium', 'long']).optional(),
    scopeCheck: scopeSettingsSchema.optional(),
    digestInstructions: z
      .string()
      .max(MAX_DIGEST_INSTRUCTIONS, `The instructions for the digest have at most ${MAX_DIGEST_INSTRUCTIONS.toLocaleString('en-US')} characters.`)
      .optional(),
  })
    // The app's own instructions are never stored as a copy, so that an improved original is used.
    .transform(({ digestInstructions, ...rest }) => {
      const own = ownInstructions(digestInstructions);
      return own === null ? rest : { ...rest, digestInstructions: own };
    }),
  walkTopic: walkTopicSchema.optional(),
});

// Each top-level field optional (not nullable); no top-level default, so `{}` parses to `{}`.
const patchSchema = createSchema.partial();

function invalidMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Invalid project';
}

// ------------------------------------------------------------------ create and patch

export type CreateProjectResult = { ok: true; project: Project } | { ok: false; error: string };

/** Validates an untrusted body against the create schema and inserts the parsed value. */
export function createProjectFrom(body: unknown): CreateProjectResult {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: invalidMessage(parsed.error) };
  // A new project runs nothing on its selection until the user says so.
  const settings = { ...parsed.data.settings, thenRun: parsed.data.settings.thenRun ?? NOTHING };
  return { ok: true, project: createProject({ ...parsed.data, settings }) };
}

export type PatchProjectResult =
  | { ok: true; project: Project }
  | { ok: false; error: string }
  | { ok: false; notFound: true };

/** Existence first, then validates `body` against the patch schema; each field present replaces the stored value whole (ADR 0001). */
export function patchProject(id: Id, body: unknown): PatchProjectResult {
  const current = getProject(id);
  if (!current) return { ok: false, notFound: true };
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: invalidMessage(parsed.error) };
  return { ok: true, project: updateProject(current, parsed.data) };
}
