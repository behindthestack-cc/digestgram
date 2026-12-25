// Digests.

import type { Digest, DigestDoc, DigestMeta, DigestSummary, Id } from '../../shared/types.js';
import type { AnalysisSnapshot } from '../snapshot.js';
import { forgetCheckOfDigest } from './runChecks.js';
import type { DigestLength } from '../../shared/digestLength.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { analysisOfRun, createRunAnalysis } from './analyses.js';
import { inTransaction } from './parts.js';
import { getRun, selectionOfRun } from './runs.js';

/**
 * Store a finished digest, and with it finish the analysis it is: `analysisId`, or else the run's
 * unfinished one, or else a new one of the run's selection. A digest of no stored run is of no
 * selection. It is all stored or nothing is.
 */
export function createDigest(d: {
  projectId: Id;
  runId: Id | null;
  analysisId?: Id;
  /** What shaped it, for an analysis that only begins with this digest. */
  snapshot?: AnalysisSnapshot;
  title: string;
  subtitle: string;
  summary: string;
  html: string;
  doc: DigestDoc;
  meta: DigestMeta;
}): DigestSummary {
  const id = newId('dig');
  const ts = nowIso();
  inTransaction(() => {
    const status = d.runId === null ? undefined : getRun(d.runId)?.status;
    if (status === 'failed' || status === 'cancelled') {
      throw new Error(`The run ${d.runId} is ${status} and can't get a digest.`);
    }
    const analysisId = d.analysisId ?? (d.runId === null ? null : unfinishedAnalysisOfRun(d.runId, d.snapshot));
    if (analysisId !== null) {
      const { changes } = getDb()
        .prepare("UPDATE analyses SET status = 'done' WHERE id = ? AND status = 'unfinished'")
        .run(analysisId);
      if (changes === 0) throw new Error(`Analysis ${analysisId} is not waiting for a digest.`);
    }
    getDb()
      .prepare(
        `INSERT INTO digests (id, project_id, run_id, title, subtitle, summary, html, doc_json, meta_json, created_at, analysis_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        d.projectId,
        d.runId,
        d.title,
        d.subtitle,
        d.summary,
        d.html,
        JSON.stringify(d.doc),
        JSON.stringify(d.meta),
        ts,
        analysisId,
      );
  });
  return { id, projectId: d.projectId, projectName: '', runId: d.runId ?? '', title: d.title, subtitle: d.subtitle, summary: d.summary, meta: d.meta, createdAt: ts };
}

/** The analysis that a digest of this run finishes; none when the run does not exist. */
function unfinishedAnalysisOfRun(runId: Id, snapshot?: AnalysisSnapshot): Id | null {
  if (selectionOfRun(runId) === '') return null;
  const own = analysisOfRun(runId);
  const waiting = getDb().prepare("SELECT 1 FROM analyses WHERE id = ? AND status = 'unfinished'").get(own);
  return waiting ? own : createRunAnalysis(runId, snapshot);
}

function rowToDigestSummary(r: Row): DigestSummary {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: (r.project_name as string) ?? '',
    runId: (r.run_id as string) ?? '',
    title: r.title as string,
    subtitle: r.subtitle as string,
    summary: r.summary as string,
    meta: json<DigestMeta>(r.meta_json, {} as DigestMeta),
    createdAt: r.created_at as string,
    // From the snapshot of its analysis; digests from before the lengths say nothing.
    ...(r.length ? { length: r.length as DigestLength } : {}),
  };
}

const SELECT_DIGESTS = `SELECT d.*, p.name AS project_name, json_extract(a.snapshot, '$.length.recorded') AS length
  FROM digests d LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN analyses a ON a.id = d.analysis_id`;

export function getDigest(id: Id): Digest | null {
  const row = getDb().prepare(`${SELECT_DIGESTS} WHERE d.id = ?`).get(id) as Row | undefined;
  if (!row) return null;
  return {
    ...rowToDigestSummary(row),
    html: row.html as string,
    doc: json<DigestDoc>(row.doc_json, { title: '', subtitle: '', summary: '', themes: [], sections: [], notable: [] }),
  };
}

export function listDigests(projectId?: Id): DigestSummary[] {
  const rows = (
    projectId
      ? getDb().prepare(`${SELECT_DIGESTS} WHERE d.project_id = ? ORDER BY d.created_at DESC`).all(projectId)
      : getDb().prepare(`${SELECT_DIGESTS} ORDER BY d.created_at DESC`).all()
  ) as Row[];
  return rows.map(rowToDigestSummary);
}

/** The digest goes. Its analysis stays with the filter verdicts, and says that the digest was deleted. */
export function deleteDigest(id: Id): void {
  inTransaction(() => {
    forgetCheckOfDigest(id);
    getDb().prepare("UPDATE analyses SET status = 'digest_deleted' WHERE id = (SELECT analysis_id FROM digests WHERE id = ?)").run(id);
    getDb().prepare('DELETE FROM digests WHERE id = ?').run(id);
  });
}
