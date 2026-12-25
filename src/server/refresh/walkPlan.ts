// The plan of a refresh's walk: built from what the old collection and the selections its walk made
// recorded, not from the project or the config. What nobody recorded is named, with what is used.

import { getConfig } from '../config.js';
import { topicForProject } from '../pipeline/brief.js';
import type { PrefilterRules } from '../pipeline/prefilter.js';
import { planRun, snapshotsOf, type RunPlan } from '../pipeline/runPlan.js';
import type { CollectionSnapshot, SelectionSnapshot, Value } from '../snapshot.js';
import type { Assumed, RefreshWindow } from '../../shared/refresh.js';
import { collectionFields } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Project, Seed } from '../../shared/types.js';
import { assumedOf, FROM, recordedOr, selectionFields } from './recordedOr.js';

export interface OldWalk {
  snapshot: CollectionSnapshot | null;
  /** The selection the walk made: with a walk topic of its own, its walk's one. */
  walkSelection: SelectionSnapshot | null;
  /** The one with the criteria, of a walk with a topic of its own. */
  criteriaSelection: SelectionSnapshot | null;
  /** When its reading began, in ms. */
  startedMs: number;
}

export interface PlannedWalk {
  plan: RunPlan;
  assumed: Assumed[];
  /** How long the old window was. */
  hours: number;
}

/** The plain values of a part of a snapshot. */
type Plain<T> = { [K in keyof T]: T[K] extends Value<infer V> ? V : never };
const plain = <T extends object>(values: T): Plain<T> => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, valueOf(v as Value<unknown>)])) as Plain<T>;

/** The better known of two records of the same value. */
const better = <T>(a: Value<T> | undefined, b: Value<T> | undefined): Value<T> | undefined =>
  a?.origin === 'recorded' || !b || b.origin === 'unknown' ? a : b.origin === 'recorded' || !a || a.origin === 'unknown' ? b : a;

export function planWalk(old: OldWalk, project: Project, window: RefreshWindow, now: number): PlannedWalk {
  const config = getConfig();
  const today = snapshotsOf(planRun({ ...project, walkTopic: undefined }, project.settings.lookbackHours, config, now));
  const own = old.criteriaSelection !== null;
  const { snapshot: c, walkSelection: s } = old;

  // The walk's topic stands in both snapshots; its selection may be deleted.
  const topic = {
    topicStatement: better(c?.walkTopic.topicStatement, s?.criteria.topicStatement),
    coverage: better(c?.walkTopic.coverage, s?.criteria.coverage),
    filterRules: better(c?.walkTopic.filterRules, s?.criteria.filterRules),
  };
  // Up to 0.4.0 a run had one pair of thresholds for its walk and its selection, and only the selection says it.
  const thresholds = {
    relevanceThreshold: better(c?.walkThresholds.relevanceThreshold, s?.thresholds.relevanceThreshold),
    minSignal: better(c?.walkThresholds.minSignal, s?.thresholds.minSignal),
  };
  const collection: CollectionSnapshot = {
    ...recordedOr({ ...c, walkTopic: topic }, today.collection, FROM.project),
    walkThresholds: recordedOr(thresholds, today.collection.walkThresholds, FROM.file),
    joinCap: recordedOr(c, { joinCap: today.collection.joinCap }, FROM.file).joinCap,
    gate: recordedOr(c?.gate, today.collection.gate, FROM.file),
  };
  const selectionOf = (of: SelectionSnapshot | null, criteria: unknown): SelectionSnapshot => ({
    ...recordedOr(of, today.selection, FROM.file),
    criteria: recordedOr(criteria, today.selection.criteria, FROM.project),
    dropKinds: recordedOr(of, { dropKinds: today.selection.dropKinds }, FROM.app).dropKinds,
  });
  // The selection with the criteria was made with the rules and Jev's settings of the walk's.
  const walk = selectionOf(s ?? old.criteriaSelection, topic);
  const judged = own ? selectionOf(old.criteriaSelection, old.criteriaSelection!.criteria) : walk;

  const hours = valueOf(collection.window.hours)!;
  const sinceMs = window === 'since' ? Math.min(old.startedMs, now) : now - hours * 3600_000;
  const base = topicForProject(project);
  const jev = plain(walk.jev);
  const joinCap = valueOf(collection.joinCap)!;
  const allowed = config.telegram.maxJoinsPerRun;
  const { main, more } = collectionFields(collection);
  const walkOnly = [...main, ...more].filter(
    (f) =>
      // Without a topic of its own, the walk asks by the criteria, which are named with the selection.
      (own || !Object.values(collection.walkTopic).includes(f.value)) &&
      (window !== 'since' || f.value !== collection.window.hours),
  );

  return {
    hours,
    assumed: [
      ...assumedOf(walkOnly),
      ...assumedOf(selectionFields(judged, ['criteria', 'thresholds', 'dropKinds'])),
      ...assumedOf(selectionFields(walk, ['jev', 'prefilter'])),
      ...(allowed < joinCap ? [{ what: 'Join cap', used: String(allowed), from: `${FROM.file}, which allows fewer than the ${joinCap} of then` }] : []),
    ],
    plan: {
      brief: { ...base, ...plain(judged.criteria) },
      walkQuestion: { brief: { ...base, ...plain(walk.criteria) }, own },
      seeds: valueOf(collection.seeds) as Seed[],
      lookbackHours: Math.max(1, Math.ceil((now - sinceMs) / 3600_000)),
      walk: {
        sinceUnix: Math.floor(sinceMs / 1000),
        ...plain(collection.walk),
        // A protection of the account: today's limit holds where it is lower.
        maxJoinsPerRun: Math.min(joinCap, allowed),
        gate: plain(collection.gate),
        prefilter: plain(walk.prefilter) as unknown as PrefilterRules,
      },
      jev: {
        ...jev,
        ...plain(collection.walkThresholds),
        // What a request may hold is a limit of the model's, not of the question.
        maxPostsPerRequest: Math.min(jev.maxPostsPerRequest, config.jev.maxPostsPerRequest),
        maxCharsPerRequest: Math.min(jev.maxCharsPerRequest, config.jev.maxCharsPerRequest),
      },
      selection: { ...plain(judged.thresholds), dropKinds: valueOf(judged.dropKinds)! },
    },
  };
}
