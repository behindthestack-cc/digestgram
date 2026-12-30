// Which models a refresh asks where the recorded ones are of another source than today's (#182): today's
// model of each role at today's source, or the recorded ones. They are written into the steps when the
// refresh is planned, so a later change of the switch changes nothing.

import { getConfig } from '../config.js';
import { modelOf, onClaude } from '../models/roles.js';
import { subscriptionUnusable } from '../models/usageStop.js';
import { recordedModels } from '../pipeline/digestAgain.js';
import { digestModels, type DigestModels } from '../pipeline/digestLimits.js';
import { NO_KEY } from '../questions/job.js';
import { READER_TEMPERATURE } from '../questions/prompt.js';
import { RECONCILER_TEMPERATURE } from '../reconciler/prompt.js';
import { openRouterKey } from '../secrets.js';
import { recorded, temperatureSent, type AnalysisSnapshot, type QuestionSnapshot } from '../snapshot.js';
import type { RefreshModels } from '../../shared/refresh.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { effortSent, onSubscription } from '../../shared/subscription.js';

/** The models that a question or a digest recorded; a digest without proofreading recorded none for it. */
export function recordedIds(snapshot: QuestionSnapshot | AnalysisSnapshot | null): string[] {
  if (!snapshot) return [];
  const models = Object.entries(snapshot.models).flatMap(([role, value]) => (role === 'jev' || role === 'filter' ? [] : [valueOf(value)]));
  return models.filter((id): id is string => typeof id === 'string' && id !== '');
}

/** Whether any of these models is of another source than today's. */
export const ofOtherSource = (ids: string[]): boolean => ids.some((id) => (onSubscription(id) !== null) !== onClaude());

/** Why these models can't be asked now, each at its source, and what to do; null when they can. */
export async function unusable(ids: string[]): Promise<string | null> {
  if (!openRouterKey() && ids.some((id) => onSubscription(id) === null)) return NO_KEY;
  return subscriptionUnusable(ids);
}

/** Whether the choice puts today's models in the place of the recorded ones of this result. */
const replaced = (snapshot: QuestionSnapshot | AnalysisSnapshot, choice: RefreshModels = 'current') => choice === 'current' && ofOtherSource(recordedIds(snapshot));

/** A temperature for a model: the recorded one, or where the subscription took none, the usual one. */
const temperatureFor = (model: string, was: QuestionSnapshot['temperature'], usual: number) => temperatureSent(model, valueOf(was) ?? usual);

/** The question as it is asked again, with today's models where the choice says so. */
export function questionAsked(old: QuestionSnapshot, choice?: RefreshModels): QuestionSnapshot {
  if (!replaced(old, choice)) return old;
  const [reader, reconciler] = [modelOf('reader'), modelOf('reconciler')];
  return {
    ...old,
    models: { reader: recorded(reader), reconciler: recorded(reconciler) },
    temperature: temperatureFor(reader, old.temperature, READER_TEMPERATURE),
    reasoningEffort: recorded(effortSent(reader, valueOf(old.reasoningEffort) ?? null)),
    reconciler: {
      ...old.reconciler,
      ownModel: recorded(false),
      temperature: temperatureFor(reconciler, old.reconciler.temperature, RECONCILER_TEMPERATURE),
      reasoningEffort: recorded(effortSent(reconciler, valueOf(old.reconciler.reasoningEffort) ?? null)),
    },
  };
}

/** The models that a digest is written with again. */
export function digestAsked(old: AnalysisSnapshot | null, choice?: RefreshModels): DigestModels {
  const cfg = getConfig();
  return old && replaced(old, choice) ? digestModels(cfg) : recordedModels(old, cfg);
}
