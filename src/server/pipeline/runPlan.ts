import type { AppConfig } from '../config.js';
import type { RunSnapshots } from '../db.js';
import { recorded } from '../snapshot.js';
import type { Project, Seed } from '../../shared/types.js';
import { topicForProject, type BriefFields } from './brief.js';
import { DROPPED_KINDS, JEV_WORDING, jevSettings, type JevLimits, type JevSettings } from './jev.js';
import { prefilterRules } from './prefilter.js';
import type { WalkSettings } from './walk.js';

/**
 * Everything that shapes a run's collection and selection, taken from the project and the config
 * once. The run works from this and nothing else, and its snapshots are made of the same values.
 */
export interface RunPlan {
  brief: BriefFields;
  seeds: Seed[];
  lookbackHours: number;
  walk: WalkSettings;
  jev: JevSettings;
  /** What the run's selection is judged by; `jev` holds the walk's thresholds. */
  selection: JevLimits;
}

export function planRun(project: Project, lookbackHours: number, config: AppConfig, now: number): RunPlan {
  const { depth, postsPerChannel, maxSimilarPerChannel, maxChannelsTotal } = project.settings;
  const { expandMinKeptPosts, expandMinChannelScore, gateSamplePosts } = config.crawl;
  return {
    brief: topicForProject(project),
    seeds: project.seeds,
    lookbackHours,
    walk: {
      sinceUnix: Math.floor((now - lookbackHours * 3600_000) / 1000),
      depth,
      postsPerChannel,
      maxSimilarPerChannel,
      maxChannelsTotal,
      maxJoinsPerRun: config.telegram.maxJoinsPerRun,
      gate: { expandMinKeptPosts, expandMinChannelScore, gateSamplePosts },
      prefilter: prefilterRules(config),
    },
    jev: jevSettings(config),
    selection: { ...config.selection, dropKinds: DROPPED_KINDS },
  };
}

/** A new run records every value. A project can't set the walk topic and the criteria apart yet, so both are the brief's. */
export function snapshotsOf({ brief, seeds, lookbackHours, walk, jev, selection }: RunPlan): RunSnapshots {
  const topic = () => ({
    topicStatement: recorded(brief.topicStatement),
    coverage: recorded(brief.coverage),
    filterRules: recorded(brief.filterRules),
  });
  const rules = walk.prefilter;
  return {
    collection: {
      version: 2,
      walkThresholds: { relevanceThreshold: recorded(jev.relevanceThreshold), minSignal: recorded(jev.minSignal) },
      walkTopic: topic(),
      seeds: recorded(seeds.map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants }))),
      window: { hours: recorded(lookbackHours), sinceUnix: recorded(walk.sinceUnix) },
      walk: {
        depth: recorded(walk.depth),
        postsPerChannel: recorded(walk.postsPerChannel),
        maxSimilarPerChannel: recorded(walk.maxSimilarPerChannel),
        maxChannelsTotal: recorded(walk.maxChannelsTotal),
      },
      joinCap: recorded(walk.maxJoinsPerRun),
      gate: {
        expandMinKeptPosts: recorded(walk.gate.expandMinKeptPosts),
        expandMinChannelScore: recorded(walk.gate.expandMinChannelScore),
        gateSamplePosts: recorded(walk.gate.gateSamplePosts),
      },
    },
    selection: {
      version: 2,
      wording: recorded(JEV_WORDING),
      dropKinds: recorded([...selection.dropKinds]),
      startedFrom: recorded(null),
      criteria: topic(),
      thresholds: { relevanceThreshold: recorded(selection.relevanceThreshold), minSignal: recorded(selection.minSignal) },
      prefilter: {
        minTextLength: recorded(rules.minTextLength),
        minViews: recorded(rules.minViews),
        dropForwards: recorded(rules.dropForwards),
        dropLinkOnly: recorded(rules.dropLinkOnly),
        dropAdPatterns: recorded(rules.dropAdPatterns),
        adPatterns: recorded(rules.adPatterns),
        nearDuplicateThreshold: recorded(rules.nearDuplicateThreshold),
        languages: recorded(rules.languages),
        linkOnlyMinLetters: recorded(rules.linkOnlyMinLetters),
        scriptMinLetters: recorded(rules.scriptMinLetters),
        scriptMinShare: recorded(rules.scriptMinShare),
        simhashBits: recorded(rules.simhashBits),
        shingles: recorded(rules.shingles),
        languageScripts: recorded(rules.languageScripts),
      },
      jev: {
        enabled: recorded(jev.enabled),
        model: recorded(jev.model),
        maxCharsPerPost: recorded(jev.maxCharsPerPost),
        maxPostsPerRequest: recorded(jev.maxPostsPerRequest),
        maxCharsPerRequest: recorded(jev.maxCharsPerRequest),
        askKind: recorded(jev.askKind),
      },
    },
  };
}
