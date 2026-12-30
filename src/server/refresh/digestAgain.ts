// Writing the digest of a refresh: with the settings the old digest recorded, on the new selection.

import * as db from '../db.js';
import { mustStillExist } from '../db/parts.js';
import { refusedStart } from '../models/usageStop.js';
import { survivorsOf, type DigestShape } from '../pipeline/digest.js';
import type { DigestModels } from '../pipeline/digestLimits.js';
import { saidBefore, shapeAgain, startDigestRun } from '../pipeline/digestAgain.js';
import { checkForDigest, digestCheckUsd } from '../scopeCheck/ofCriteria.js';
import type { AnalysisSnapshot } from '../snapshot.js';
import { heldAtStop } from '../stop.js';
import type { Assumed } from '../../shared/refresh.js';
import { digestSettings, type SnapshotField } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { plus } from './prices.js';
import { assumedOf, FROM } from './recordedOr.js';
import { counterpart, gate, nothingKept, projectOf, type Begun, type Chain } from './step.js';
import type { SpecOf, StoredStep } from './types.js';

/** The settings of a digest that a user or the config chooses. The others are the app's own rules, and the window is the collection's. */
const CHOSEN = [
  'Length', 'Whose instructions to the writer', 'Writer model', 'Writer temperature', 'Model effort', 'Reader model', 'Reader effort', 'Characters per request to a reader',
  'Most characters for the writer', 'Longest answer, in tokens', 'Proofreading', 'Proofreading model', 'Sections when the project names none',
];

function assumedFor({ snapshot }: DigestShape, old: AnalysisSnapshot | null): Assumed[] {
  const fields = (of: AnalysisSnapshot): SnapshotField[] => [
    { label: 'Language', value: of.language },
    { label: 'Sections', value: of.sections, format: (v: string[]) => v },
    { label: 'Note on the sources', value: of.sourceNote },
    ...digestSettings(of).filter((f) => CHOSEN.includes(f.label)),
  ];
  const before = new Map((old ? fields(old) : []).map((f) => [f.label, f.value]));
  return assumedOf(
    fields(snapshot).map((f) => {
      const was = before.get(f.label);
      if (was && was.origin !== 'unknown') return { ...f, value: was };
      return { ...f, value: { origin: 'reconstructed', reconstructed: valueOf(f.value), from: FROM.digest } };
    }),
  );
}

/** What a digest of this selection is written with, by what the old one recorded but for `models`, and what it costs. */
export async function digestFor(selectionId: Id, old: AnalysisSnapshot | null, projectId: Id, models?: DigestModels) {
  const snapshot = db.selectionSnapshot(selectionId);
  const again = await shapeAgain(selectionId, old, projectOf(projectId), {
    criteria: {
      topicStatement: valueOf(snapshot?.criteria.topicStatement),
      coverage: valueOf(snapshot?.criteria.coverage),
      filterRules: valueOf(snapshot?.criteria.filterRules),
    },
    jev: snapshot?.jev.model ?? { origin: 'unknown' },
    models,
  });
  return { ...again, assumed: assumedFor(again.shape, old) };
}

export async function beginDigest(chain: Chain, step: StoredStep, spec: SpecOf<'digest'>): Promise<Begun> {
  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId || !db.selectionRecord(selectionId)) return { error: 'The selection of this digest is gone.' };
  if (nothingKept(selectionId)) {
    step.notes = ['The selection kept no post, so there is nothing to write a digest from.'];
    return { done: true };
  }
  const { cfg, shape, range } = await digestFor(selectionId, spec.snapshot, chain.projectId, spec.models);
  const held = refusedStart(shape.models.writer);
  if (held) return { error: held };
  const earlier = step.runId ? db.getRun(step.runId) : null;
  const survivors = await survivorsOf(selectionId);
  // It can be deleted while they are read, and then nothing below says so in words.
  mustStillExist('selection', selectionId);
  const known = earlier?.analysisId ? saidBefore(earlier.analysisId, survivors) : undefined;

  const cost = range(survivors);
  const check = await digestCheckUsd(selectionId);
  await heldAtStop();
  const asking = gate(step, { nowUsd: plus(cost.costUsd, check), nowHighUsd: plus(cost.costHighUsd, check) });
  if (asking) return asking;

  return { run: startDigestRun({ projectId: chain.projectId, selectionId, cfg, shape, survivors, known, startCheck: checkForDigest, earlier }) };
}
