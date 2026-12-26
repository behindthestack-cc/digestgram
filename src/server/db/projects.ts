// The projects as they are stored. What a body may say is checked in ../projects.ts.

import type { Id, Project, ProjectBrief, ProjectSettings, ProjectSummary } from '../../shared/types.js';
import { UNSET_CHOICE } from '../../shared/thenRun.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import { walkTopicToSave, type WalkTopic } from '../../shared/walkTopic.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';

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

/** Unvalidated update, only for `patchProject`, which checks the body first, and for the two below. Not in ../db.ts, so that nobody else takes it (ADR 0001). */
export function updateProject(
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
