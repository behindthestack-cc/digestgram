// Writing a digest from a selection: a job, and so a run. It walks nowhere and needs no Telegram.

import { setImmediate } from 'node:timers/promises';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { shapeDigest, windowEndOf, writeDigestFrom, type DigestShape } from '../pipeline/digest.js';
import { openRunLedger } from '../pipeline/runLedger.js';
import { recorded, reconstructed, unknown, type SelectionSnapshot, type Value } from '../snapshot.js';
import { errorMessage } from '../util.js';
import { appVersion } from '../version.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, RunStats } from '../../shared/types.js';

export type StartDigestResult = { ok: true; runId: Id } | { ok: false; error: string };

/** The channels a walk read, which are what the digest says it was made from. */
const READ = new Set(['fetched', 'gated_out', 'expanded']);

/** The numbers of the collection and the selection that the digest and the run's page show. */
function statsOf(collectionId: Id, selectionId: Id): RunStats {
  const stats = db.emptyStats();
  const channels = db.listChannels(collectionId);
  const read = channels.filter((c) => READ.has(c.status));
  const posts = db.listPosts(selectionId);
  stats.funnel.channelsDiscovered = channels.length;
  stats.funnel.channelsFetched = read.length;
  stats.funnel.channelsExpanded = channels.filter((c) => c.status === 'expanded').length;
  stats.funnel.channelsGatedOut = channels.filter((c) => c.status === 'gated_out').length;
  stats.funnel.postsFetched = posts.length;
  stats.funnel.postsAfterPrefilter = posts.filter((p) => p.prefilter === 'keep').length;
  stats.funnel.postsAfterJev = posts.filter((p) => p.prefilter === 'keep' && p.jev?.keep).length;
  stats.depthReached = Math.max(0, ...read.map((c) => c.depth));
  return stats;
}

/** The model that judged the posts, or null when Jev was off; no surer than the selection is of either. */
function jevModelOf({ enabled, model }: SelectionSnapshot['jev']): Value<string | null> {
  if (enabled.origin === 'unknown') return unknown;
  const used = valueOf(enabled) ? model : recorded(null);
  const value = valueOf<string | null>(used);
  return enabled.origin === 'reconstructed' && value !== undefined ? reconstructed(value, enabled.from) : used;
}

export function startDigestJob(selectionId: Id): StartDigestResult {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return { ok: false, error: 'Selection not found.' };
  if (selection.status === 'being_made') return { ok: false, error: 'This selection is still being made. Try again when it is done.' };
  const project = db.getProject(selection.projectId);
  if (!project) return { ok: false, error: 'Project not found.' };

  // Everything that shapes the digest is read here, once: project and config can change meanwhile.
  const cfg = getConfig();
  const snapshot = db.selectionSnapshot(selectionId);
  const collection = db.collectionSnapshot(selection.collectionId);
  const shape = shapeDigest({
    project,
    cfg,
    criteria: {
      topicStatement: valueOf(snapshot?.criteria.topicStatement),
      coverage: valueOf(snapshot?.criteria.coverage),
      filterRules: valueOf(snapshot?.criteria.filterRules),
    },
    since: collection?.window.sinceUnix ?? unknown,
    windowEnd: windowEndOf(selection.collectionId),
    jev: snapshot ? jevModelOf(snapshot.jev) : unknown,
  });

  const stats = statsOf(selection.collectionId, selectionId);
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: cfg.llm.filterModel, writer: cfg.llm.writerModel, jev: shape.jevModel ?? '' };
  const runId = db.createDigestRun({ projectId: project.id, collectionId: selection.collectionId, selectionId, stats });
  void execute(runId, selection.collectionId, selectionId, shape).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { ok: true, runId };
}

async function execute(runId: Id, collectionId: Id, selectionId: Id, shape: DigestShape): Promise<void> {
  const ledger = openRunLedger(runId);
  try {
    // Let the request be answered first, so that a cancel right after it is seen.
    await setImmediate();
    const digestId = await writeDigestFrom({
      runId,
      collectionId,
      selectionId,
      shape,
      ledger,
      cancelled: () => ledger.cancelRequested(),
    });
    if (digestId === null) ledger.cancelled();
    else ledger.done(digestId);
  } catch (err) {
    ledger.fail(errorMessage(err));
  } finally {
    ledger.release();
  }
}
