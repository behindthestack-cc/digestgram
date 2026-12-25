// The plan of a refresh's walk: built from what the old collection and the selection its walk made
// recorded, not from the project or the config. What nobody recorded is named, with what is used.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { topicForProject } from '../pipeline/brief.js';
import { DROPPED_KINDS, jevSettings } from '../pipeline/jev.js';
import { prefilterRules, type PrefilterRules } from '../pipeline/prefilter.js';
import type { RunPlan } from '../pipeline/runPlan.js';
import type { CollectionSnapshot, SelectionSnapshot, Value } from '../snapshot.js';
import type { Assumed, RefreshWindow } from '../../shared/refresh.js';
import type { Project, Seed } from '../../shared/types.js';

export interface OldWalk {
  snapshot: CollectionSnapshot | null;
  /** The selection the walk made: with a walk topic of its own, its walk's one. */
  walkSelection: SelectionSnapshot | null;
  /** The one with the criteria, of a walk with a topic of its own. */
  criteriaSelection: SelectionSnapshot | null;
  /** The end of its reading, in ms. */
  endedMs: number;
}

export interface Planned {
  plan: RunPlan;
  assumed: Assumed[];
}

const shown = (v: unknown): string =>
  Array.isArray(v) ? (v.length ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ') : 'none') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);

/** Protections of the app and of Telegram may be stricter now than they were. */
const stricter = (old: number, now: number) => Math.min(old, now);

export function planWalk(old: OldWalk, project: Project, window: RefreshWindow, now: number): Planned {
  const config = getConfig();
  const assumed: Assumed[] = [];
  /** The recorded value; otherwise the reconstructed one or the stand-in, which is then named. */
  function take<T>(what: string, value: Value<T> | undefined, standIn: T, from: string): T {
    if (value?.origin === 'recorded') return value.recorded;
    const used = value?.origin === 'reconstructed' ? value.reconstructed : standIn;
    assumed.push({ what, used: shown(used), from: value?.origin === 'reconstructed' ? value.from : from });
    return used;
  }
  const FILE = 'the config file as it is now';
  const PROJECT = 'the project as it is now';
  const c = old.snapshot;
  const s = old.walkSelection;
  const settings = project.settings;
  const current = topicForProject(project);
  const jevNow = jevSettings(config);
  const rulesNow = prefilterRules(config);

  const topic = (of: SelectionSnapshot | null, what: string) => ({
    ...current,
    topicStatement: take(`${what}: topic`, of?.criteria.topicStatement, current.topicStatement, PROJECT),
    coverage: take(`${what}: what it covers`, of?.criteria.coverage, current.coverage, PROJECT),
    filterRules: take(`${what}: what is left out`, of?.criteria.filterRules, current.filterRules, PROJECT),
  });
  const own = old.criteriaSelection !== null;
  const walkBrief = topic(s, own ? 'Walk topic' : 'Criteria');
  const brief = own ? topic(old.criteriaSelection, 'Criteria') : walkBrief;

  const length = take('Length of the window in hours', c?.window.hours, settings.lookbackHours, PROJECT);
  const sinceMs = window === 'since' ? old.endedMs : now - length * 3600_000;

  const prefilter = Object.fromEntries(
    (Object.keys(rulesNow) as (keyof PrefilterRules)[]).map((key) => [key, take(`Prefilter: ${key}`, s?.prefilter[key] as Value<unknown> | undefined, rulesNow[key], FILE)]),
  ) as unknown as PrefilterRules;

  const enabled = take('Jev switched on', s?.jev.enabled, jevNow.enabled, FILE);
  const jev = {
    enabled,
    model: take('Jev’s model', s?.jev.model, jevNow.model, FILE),
    relevanceThreshold: take('The walk’s relevance threshold', c?.walkThresholds.relevanceThreshold, config.selection.relevanceThreshold, FILE),
    minSignal: take('The walk’s lowest signal', c?.walkThresholds.minSignal, config.selection.minSignal, FILE),
    maxCharsPerPost: take('Most characters of a post Jev gets', s?.jev.maxCharsPerPost, jevNow.maxCharsPerPost, FILE),
    maxPostsPerRequest: stricter(take('Most posts in a request to Jev', s?.jev.maxPostsPerRequest, jevNow.maxPostsPerRequest, FILE), jevNow.maxPostsPerRequest),
    maxCharsPerRequest: stricter(take('Most characters in a request to Jev', s?.jev.maxCharsPerRequest, jevNow.maxCharsPerRequest, FILE), jevNow.maxCharsPerRequest),
    askKind: take('Jev asks what kind a post is', s?.jev.askKind, jevNow.askKind, FILE),
  };
  const criteria = own ? old.criteriaSelection : s;
  const selection = {
    relevanceThreshold: take('Relevance threshold', criteria?.thresholds.relevanceThreshold, config.selection.relevanceThreshold, FILE),
    minSignal: take('Lowest signal', criteria?.thresholds.minSignal, config.selection.minSignal, FILE),
    dropKinds: take('Kinds of post that are dropped', criteria?.dropKinds, [...DROPPED_KINDS], 'the app'),
  };
  const seeds: Seed[] = take('Seed channels', c?.seeds, project.seeds, PROJECT) as Seed[];

  return {
    assumed,
    plan: {
      brief,
      walkQuestion: { brief: walkBrief, own },
      seeds,
      lookbackHours: Math.max(1, Math.ceil((now - sinceMs) / 3600_000)),
      walk: {
        sinceUnix: Math.floor(sinceMs / 1000),
        depth: take('Depth', c?.walk.depth, settings.depth, PROJECT),
        postsPerChannel: take('Posts per channel', c?.walk.postsPerChannel, settings.postsPerChannel, PROJECT),
        maxSimilarPerChannel: take('Similar channels per channel', c?.walk.maxSimilarPerChannel, settings.maxSimilarPerChannel, PROJECT),
        maxChannelsTotal: take('Most channels', c?.walk.maxChannelsTotal, settings.maxChannelsTotal, PROJECT),
        maxJoinsPerRun: stricter(take('Most channels expanded', c?.joinCap, config.telegram.maxJoinsPerRun, FILE), config.telegram.maxJoinsPerRun),
        gate: {
          expandMinKeptPosts: take('Gate: posts kept to go on', c?.gate.expandMinKeptPosts, config.crawl.expandMinKeptPosts, FILE),
          expandMinChannelScore: take('Gate: score to go on', c?.gate.expandMinChannelScore, config.crawl.expandMinChannelScore, FILE),
          gateSamplePosts: take('Gate: posts it looks at', c?.gate.gateSamplePosts, config.crawl.gateSamplePosts, FILE),
        },
        prefilter,
      },
      jev,
      selection,
    },
  };
}

/** The end of a collection's reading in ms: noted, or else when it was made. */
export function endedMsOf(collectionId: string, createdAt: string): number {
  const stored = db.readEndedOf(collectionId);
  const at = stored.origin === 'recorded' ? stored.recorded : stored.origin === 'reconstructed' ? stored.reconstructed : (db.walkFinishedAt(collectionId) ?? createdAt);
  return new Date(at).getTime();
}
