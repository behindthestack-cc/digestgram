import { z } from 'zod';
import { QUESTION_TARGETS } from '../shared/types.js';
import type { Id, Project, ProjectBrief, ProjectSettings, ProjectSummary } from '../shared/types.js';
import { NOTHING, UNSET_CHOICE } from '../shared/thenRun.js';
import { DEFAULT_LENGTH, MAX_DIGEST_INSTRUCTIONS, type DigestLength } from '../shared/digestLength.js';
import { ownInstructions } from './pipeline/digestPrompt.js';
import { scopeSettingsSchema } from './scopeCheck/projectSettings.js';
import { walkTopicToSave, type WalkTopic } from '../shared/walkTopic.js';
import { getDb, json, newId, nowIso, type Row } from './sqlite.js';

// ------------------------------------------------------------------ schema

/** The bounds of a project's lookback; a run's own window is held to the same ones. */
export const lookbackHoursSchema = z.number().int().min(1).max(24 * 90);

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
    postsPerChannel: z.number().int().min(10).max(400),
    maxChannelsTotal: z.number().int().min(1).max(300),
    maxSimilarPerChannel: z.number().int().min(1).max(50),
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

// ------------------------------------------------------------------ rows

function walkTopicOfRow(row: Row): { walkTopic?: WalkTopic } {
  const stored = json<WalkTopic | null>(row.walk_topic_json, null);
  return stored ? { walkTopic: stored } : {};
}

const walkTopicColumn = (topic: WalkTopic | null | undefined): string | null => (topic ? JSON.stringify(topic) : null);

function rowToProject(row: Row): Project {
  return {
    id: row.id as string,
    name: row.name as string,
    brief: json<ProjectBrief>(row.brief_json, {
      description: '',
      answers: [],
      keywords: [],
      topicStatement: '',
      exclusions: [],
    }),
    seeds: json(row.seeds_json, []),
    settings: json<ProjectSettings>(row.settings_json, {
      depth: 1,
      lookbackHours: 72,
      postsPerChannel: 100,
      maxChannelsTotal: 60,
      maxSimilarPerChannel: 12,
      language: 'auto',
    }),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    ...walkTopicOfRow(row),
  };
}

// ------------------------------------------------------------------ CRUD

/** Trusted typed insert: no validation. */
export function createProject(p: Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'walkTopic'> & { walkTopic?: WalkTopic | null }): Project {
  const id = newId('prj');
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at, walk_topic_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, p.name, JSON.stringify(p.brief), JSON.stringify(p.seeds), JSON.stringify(p.settings), ts, ts, walkTopicColumn(walkTopicToSave(p.walkTopic)));
  return getProject(id)!;
}

export type CreateProjectResult = { ok: true; project: Project } | { ok: false; error: string };

/** Validates an untrusted body against the create schema and inserts the parsed value. */
export function createProjectFrom(body: unknown): CreateProjectResult {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: invalidMessage(parsed.error) };
  // A new project runs nothing on its selection until the user says so.
  const settings = { ...parsed.data.settings, thenRun: parsed.data.settings.thenRun ?? NOTHING };
  return { ok: true, project: createProject({ ...parsed.data, settings }) };
}

export function getProject(id: Id): Project | null {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined;
  return row ? rowToProject(row) : null;
}

export function listProjects(): ProjectSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT p.*,
              -- runCount has always counted the walks; other jobs are runs too.
              (SELECT COUNT(*) FROM runs r WHERE r.project_id = p.id AND r.kind = 'walk') AS run_count,
              (SELECT COUNT(*) FROM digests d WHERE d.project_id = p.id) AS digest_count
       FROM projects p ORDER BY p.created_at DESC`,
    )
    .all() as Row[];
  return rows.map((r) => ({ ...rowToProject(r), runCount: Number(r.run_count ?? 0), digestCount: Number(r.digest_count ?? 0) }));
}

/** Unvalidated update, private: patchProject and rememberThenRun are the only callers. */
function updateProject(
  current: Project,
  patch: Partial<Pick<Project, 'name' | 'brief' | 'seeds' | 'settings'>> & { walkTopic?: WalkTopic | null },
): Project {
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE projects SET name = ?, brief_json = ?, seeds_json = ?, settings_json = ?, updated_at = ?, walk_topic_json = ?
       WHERE id = ?`,
    )
    .run(
      next.name,
      JSON.stringify(next.brief),
      JSON.stringify(next.seeds),
      JSON.stringify(next.settings),
      nowIso(),
      walkTopicColumn(next.walkTopic),
      current.id,
    );
  return getProject(current.id)!;
}

export type PatchProjectResult =
  | { ok: true; project: Project }
  | { ok: false; error: string }
  | { ok: false; notFound: true };

/** Keeps the choice “then run” that a run was started with, in the project as it is stored now. */
export function rememberThenRun(projectId: Id, choice: string): void {
  const project = getProject(projectId);
  if (!project || (project.settings.thenRun ?? UNSET_CHOICE) === choice) return;
  updateProject(project, { settings: { ...project.settings, thenRun: choice } });
}

/** Keeps the length a digest was started with, as `rememberThenRun` does. */
export function rememberDigestLength(projectId: Id, digestLength: DigestLength): void {
  const project = getProject(projectId);
  if (!project || (project.settings.digestLength ?? DEFAULT_LENGTH) === digestLength) return;
  updateProject(project, { settings: { ...project.settings, digestLength } });
}

/** Existence first, then validates `body` against the patch schema; each field present replaces the stored value whole (ADR 0001). */
export function patchProject(id: Id, body: unknown): PatchProjectResult {
  const current = getProject(id);
  if (!current) return { ok: false, notFound: true };
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: invalidMessage(parsed.error) };
  return { ok: true, project: updateProject(current, parsed.data) };
}
