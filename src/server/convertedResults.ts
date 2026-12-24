import type { DatabaseSync } from 'node:sqlite';

/**
 * What the conversion to version 2 works out for stored runs: when the reading of each collection
 * ended, and the snapshot of each analysis (#89).
 *
 * **Open until 0.5.0 is released, frozen with the conversion afterwards.** It leans on no code that
 * can change later: the shapes and the reading of old rows are written out here.
 */

type Json = Record<string, unknown>;
type Value = { origin: 'recorded'; recorded: unknown } | { origin: 'reconstructed'; reconstructed: unknown; from: string } | { origin: 'unknown' };

const UNKNOWN: Value = { origin: 'unknown' };
const recorded = (v: unknown): Value => (v === undefined ? UNKNOWN : { origin: 'recorded', recorded: v });

const INTERRUPTED = 'The server stopped during this run.';
const FROM_EVENT = "the run's first event after its walk";
const FROM_DIGEST = "the end of the window of the run's digest";

/** A JSON object, or an empty one for anything else: an old row may lack keys or be broken. */
function object(json: unknown): Json {
  try {
    const value = JSON.parse(String(json ?? ''));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
  } catch {
    return {};
  }
}

/** A time as a digest's meta says it, `2025-04-12 09:00 UTC`, in milliseconds. */
function digestTime(text: unknown): number | undefined {
  const [, day, time] = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC$/.exec(String(text)) ?? [];
  const ms = Date.parse(`${day}T${time}:00Z`);
  return Number.isFinite(ms) ? ms : undefined;
}

/** The first event of the run that shows its walk was over, or that it ended. */
function firstEventAfterWalk(d: DatabaseSync, runId: string): number | undefined {
  const row = d
    .prepare(
      `SELECT min(ts) AS ts FROM run_events WHERE run_id = ? AND (
         type = 'phase' AND CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.phase') END IN ('llm_filter', 'write', 'proofread', 'render')
         OR type = 'llm'
         OR type = 'error' AND message <> '${INTERRUPTED}')`,
    )
    .get(runId);
  return typeof row?.ts === 'number' ? row.ts : undefined;
}

/** When the reading of the collection of a run ended, or undefined when nothing says so. */
export function readEndedOfOldRun(d: DatabaseSync, runId: string): { at: string; from: string } | undefined {
  const event = firstEventAfterWalk(d, runId);
  if (event !== undefined) return { at: new Date(event).toISOString(), from: FROM_EVENT };
  const digests = d.prepare('SELECT meta_json FROM digests WHERE run_id = ? ORDER BY created_at DESC, id DESC').all(runId);
  for (const digest of digests) {
    const end = digestTime(object(digest.meta_json).windowTo);
    if (end !== undefined) return { at: new Date(end).toISOString(), from: FROM_DIGEST };
  }
  return undefined;
}

const strings = (v: unknown): string[] | undefined =>
  v === undefined || v === null ? [] : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;
const cleaned = (v: unknown): string[] | undefined => strings(v)?.map((x) => x.trim()).filter(Boolean);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** The brief's fields as the releases read them; undefined for an empty brief. */
function briefOf(brief: Json, projectName: string) {
  if (Object.keys(brief).length === 0) return undefined;
  const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const rules = strings(brief.filterRules ?? brief.exclusions);
  return {
    topicStatement:
      trimmed(brief.topicStatement) || trimmed(brief.description) || `Posts from the Telegram bubble "${projectName}"`,
    coverage: cleaned(brief.coverage),
    filterRules: rules?.filter(Boolean),
    sections: cleaned(brief.sections),
    sourceNote: brief.sourceNote === undefined || brief.sourceNote === null ? '' : text(brief.sourceNote)?.trim() ?? '',
  };
}

const EFFORTS = ['minimal', 'low', 'medium', 'high'];

interface AnalysisRow {
  id: string;
  run_created_at: string | null;
  stats_json: string | null;
  name: string;
  brief_json: string;
  settings_json: string;
  updated_at: string;
  meta_json: string | null;
}

function snapshotOf(row: AnalysisRow): Json {
  const meta = object(row.meta_json);
  const stats = object(row.stats_json);
  // A change in the same millisecond as the start could have come first or second.
  const unchanged = row.run_created_at !== null && String(row.updated_at) < row.run_created_at;
  const brief = unchanged ? briefOf(object(row.brief_json), String(row.name)) : undefined;
  const settings = unchanged ? object(row.settings_json) : {};
  const metaModels = object(JSON.stringify(meta.models ?? {}));
  const statModels = object(JSON.stringify(stats.models ?? {}));
  const model = (key: string): Value => {
    if (Object.hasOwn(metaModels, key)) return recorded(metaModels[key]);
    return recorded(text(statModels[key]));
  };
  const unix = (v: unknown): Value => {
    const ms = digestTime(v);
    return recorded(ms === undefined ? undefined : ms / 1000);
  };
  const projectName = text(meta.projectName) ?? (unchanged ? String(row.name) : undefined);
  const effort = EFFORTS.includes(String(settings.reasoningEffort)) ? String(settings.reasoningEffort) : undefined;
  return {
    version: 2,
    projectName: recorded(projectName),
    topicStatement: recorded(text(meta.topicStatement) ?? brief?.topicStatement),
    coverage: recorded(brief?.coverage),
    filterRules: recorded(brief?.filterRules),
    criteriaFromProject: UNKNOWN,
    sections: recorded(brief?.sections),
    sourceNote: recorded(brief?.sourceNote),
    language: recorded(text(settings.language)),
    reasoningEffort: recorded(effort),
    window: { sinceUnix: unix(meta.windowFrom), untilUnix: unix(meta.windowTo) },
    models: { writer: model('writer'), filter: model('filter'), proofread: UNKNOWN, jev: model('jev') },
    proofreading: UNKNOWN,
    limits: Object.fromEntries(
      [
        'filterStage', 'autoSkipFilterMaxChars', 'filterInputCap', 'filterBatchPosts', 'writerMaxInputChars', 'postOverheadChars',
        'mechanicalGistChars', 'maxItemsForWriter', 'writerPostChars', 'writerMaxTokens', 'temperature', 'sectionIds',
      ].map((key) => [key, UNKNOWN]),
    ),
  };
}

export const convertedResults = {
  apply(d: DatabaseSync): void {
    const setRead = d.prepare('UPDATE collections SET read_ended = ? WHERE id = ?');
    for (const run of d.prepare('SELECT id, collection_id FROM runs ORDER BY id').all()) {
      const ended = readEndedOfOldRun(d, String(run.id));
      if (ended) {
        setRead.run(JSON.stringify({ origin: 'reconstructed', reconstructed: ended.at, from: ended.from }), run.collection_id!);
      }
    }
    const setSnapshot = d.prepare('UPDATE analyses SET snapshot = ? WHERE id = ?');
    const analyses = d
      .prepare(
        `SELECT a.id, r.created_at AS run_created_at, r.stats_json, p.name, p.brief_json, p.settings_json, p.updated_at, g.meta_json
         FROM analyses a
         JOIN selections s ON s.id = a.selection_id
         JOIN collections c ON c.id = s.collection_id
         JOIN projects p ON p.id = c.project_id
         LEFT JOIN runs r ON r.selection_id = s.id
         LEFT JOIN digests g ON g.analysis_id = a.id
         ORDER BY a.id`,
      )
      .all() as unknown as AnalysisRow[];
    for (const row of analyses) setSnapshot.run(JSON.stringify(snapshotOf(row)), row.id);
  },

  /** Every analysis has a snapshot, and a collection's end of reading is marked as reconstructed or unknown. */
  compare(d: DatabaseSync): string[] {
    const bad = (sql: string) => Number(d.prepare(sql).get()!.n);
    const analyses = bad(
      `SELECT count(*) AS n FROM analyses WHERE snapshot IS NULL OR NOT json_valid(snapshot) OR json_extract(snapshot, '$.version') IS NOT 2`,
    );
    const collections = bad(
      `SELECT count(*) AS n FROM collections WHERE read_ended IS NOT NULL
         AND (NOT json_valid(read_ended) OR json_extract(read_ended, '$.origin') IS NOT 'reconstructed')`,
    );
    return [
      ...(analyses ? [`${analyses} analyses have no readable snapshot`] : []),
      ...(collections ? [`${collections} collections hold an end of reading that isn't marked as reconstructed`] : []),
    ];
  },
};
