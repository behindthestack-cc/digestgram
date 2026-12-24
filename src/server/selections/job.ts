// Making a selection from another one: a job, and so a run. It judges the stored answers, asks no
// model and needs no Telegram.

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { openRunLedger } from '../pipeline/runLedger.js';
import { recorded, type SelectionSnapshot, type Value } from '../snapshot.js';
import { errorMessage } from '../util.js';
import { appVersion } from '../version.js';
import type { StartedSelection } from '../../shared/newSelection.js';
import { sameSetting, type SelectionSettings, type SettingKey } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { isChanged, judge, nameFrom } from './judge.js';
import { readSource, type Source } from './source.js';

/** How many posts are written before the job looks whether it was cancelled. */
const BATCH = 500;

/** What a new selection is shaped by: what it was started from, with the values that were applied. */
function snapshotOf(source: Source, settings: SelectionSettings): SelectionSnapshot | undefined {
  const { snapshot } = source;
  if (!snapshot) return undefined;
  const changed = isChanged(source, settings);
  /** A value that wasn't touched keeps where it came from; one that nobody knew is recorded once it is applied. */
  const applied = <T>(key: SettingKey, stored: Value<T>, now: T): Value<T> => {
    if (!changed) return stored;
    return stored.origin !== 'unknown' && sameSetting(key, source.start.settings, settings) ? stored : recorded(now);
  };
  return {
    ...snapshot,
    startedFrom: recorded(source.selectionId),
    thresholds: {
      relevanceThreshold: applied('relevanceThreshold', snapshot.thresholds.relevanceThreshold, settings.relevanceThreshold),
      minSignal: applied('minSignal', snapshot.thresholds.minSignal, settings.minSignal),
    },
    dropKinds: applied<string[]>('dropKinds', snapshot.dropKinds, settings.dropKinds),
  };
}

export type StartResult = ({ ok: true } & StartedSelection) | { ok: false; error: string };

export function startSelectionJob(sourceId: Id, settings: SelectionSettings, name?: string): StartResult {
  const source = readSource(sourceId);
  if (!source) return { ok: false, error: 'Selection not found.' };
  if (source.status === 'being_made') return { ok: false, error: 'This selection is still being made. Try again when it is done.' };

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models.jev = valueOf(source.snapshot?.jev.model) ?? '';
  const { runId, selectionId } = db.createSelectionRun({
    projectId: source.projectId,
    collectionId: source.collectionId,
    stats,
    snapshot: snapshotOf(source, settings),
    name: name?.trim() || nameFrom(source, settings),
    madeName: nameFrom(source, settings),
    fromSelectionId: sourceId,
  });
  void execute(runId, selectionId, source, settings).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { ok: true, runId, selectionId };
}

async function execute(runId: Id, selectionId: Id, source: Source, settings: SelectionSettings): Promise<void> {
  const ledger = openRunLedger(runId);
  try {
    ledger.phase('select');
    const posts = judge(source, db.selectionPostRows(source.selectionId), settings);
    for (let at = 0; at < posts.length; at += BATCH) {
      // Between the batches the server answers other requests, a cancel among them.
      await setImmediate();
      if (ledger.cancelRequested()) return ledger.cancelled();
      db.insertSelectionPosts(selectionId, posts.slice(at, at + BATCH));
    }
    await setImmediate();
    if (ledger.cancelRequested()) return ledger.cancelled();
    ledger.selectionMade({
      read: posts.length,
      afterPrefilter: posts.filter((p) => p.prefilter !== 'drop').length,
      kept: posts.filter((p) => p.kept).length,
    });
    db.finishSelection(selectionId);
    ledger.done(null);
  } catch (err) {
    ledger.fail(errorMessage(err));
  } finally {
    ledger.release();
  }
}
