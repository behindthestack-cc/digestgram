import type { DatabaseSync } from 'node:sqlite';
import { topicForProject, type BriefFields } from './pipeline/brief.js';
import {
  parseCollectionSnapshot,
  parseSelectionSnapshot,
  reconstructed,
  recorded,
  unknown,
  type CollectionSnapshot,
  type SelectionSnapshot,
  type Value,
} from './snapshot.js';
import type { ProjectBrief, Seed } from '../shared/types.js';

/**
 * The snapshots of the runs that releases up to 0.3.1 stored (see conversions.ts). What a run or
 * its digest stored is recorded, what can be worked out is reconstructed, the rest is unknown.
 * The project counts as the run's own only if it was not changed since before the run started.
 * The config file as it is now says nothing about an old run, and neither does the clock: nothing
 * here reads either, so converting a database twice gives the same snapshots.
 */

/**
 * The numbers and lists in the prefilter of every release up to 0.3.1. Written out here, and not
 * taken from the prefilter, because a later version may change its own.
 */
const PREFILTER_CODE_UP_TO_0_3_1 = {
  linkOnlyMinLetters: 12,
  scriptMinLetters: 8,
  scriptMinShare: 0.6,
  simhashBits: 64,
  shingles: [
    { minWords: 6, size: 3 },
    { minWords: 3, size: 2 },
  ],
  languageScripts: {
    ru: 'cyrillic', uk: 'cyrillic', be: 'cyrillic', bg: 'cyrillic', sr: 'cyrillic',
    en: 'latin', de: 'latin', fr: 'latin', es: 'latin', it: 'latin', pt: 'latin', pl: 'latin', nl: 'latin', tr: 'latin',
  } as Record<string, 'cyrillic' | 'latin'>,
};

const FROM_CODE = 'the code of every release up to 0.3.1';
const FROM_PROJECT = 'the project as it is now, which was changed at or after the start of the run';
const FROM_SEED_CHANNELS = 'the channels at depth 0; a seed that could not be resolved is missing';
const FROM_DIGEST_WINDOW = "the digest's window and the run's start";
const FROM_START = "the run's start and its window";

type Json = Record<string, unknown>;

/** A JSON object, or an empty one for anything else: an old row may lack keys or be broken. */
function object(json: unknown): Json {
  try {
    const value = JSON.parse(String(json ?? ''));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
  } catch {
    return {};
  }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nameOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

interface RunRow {
  id: string;
  collection_id: string;
  selection_id: string;
  project_id: string;
  digest_id: string | null;
  created_at: string;
  stats_json: string;
}

interface Old {
  run: RunRow;
  stats: Json;
  /** The stored meta of the run's digest; empty when it has none. */
  meta: Json;
  project: { name: string; brief: Json; seeds: unknown; settings: Json; unchanged: boolean };
}

/** A value of the project: recorded when the project has not changed since the run started. */
function ofProject<T>(project: Old['project'], value: T | undefined): Value<T> {
  if (value === undefined) return unknown;
  return project.unchanged ? recorded(value) : reconstructed(value, FROM_PROJECT);
}

/** The brief's topic statement, coverage and filter rules, as the stages read them (ADR 0002). */
function topicOf({ meta, project }: Old) {
  let brief: BriefFields | undefined;
  if (Object.keys(project.brief).length > 0) {
    try {
      brief = topicForProject({ name: project.name, brief: project.brief as unknown as ProjectBrief });
    } catch {
      // A brief with something else than text where text belongs: nobody can say what it asked.
    }
  }
  const statement = nameOf(meta.topicStatement);
  return () => ({
    // Every release has stored the topic statement it used with its digest.
    topicStatement: statement === null ? ofProject(project, brief?.topicStatement) : recorded(statement),
    coverage: ofProject(project, brief?.coverage),
    filterRules: ofProject(project, brief?.filterRules),
  });
}

function seedsOf(d: DatabaseSync, { run, project }: Old): Value<Seed[]> {
  const fromProject = Array.isArray(project.seeds) ? project.seeds.map(seedOf) : undefined;
  if (project.unchanged && fromProject) return recorded(fromProject);
  const atStart = d
    .prepare('SELECT tg_id AS tgId, username, title, participants FROM collection_channels WHERE collection_id = ? AND depth = 0 ORDER BY rowid')
    .all(run.collection_id);
  if (atStart.length > 0) return reconstructed(atStart.map(seedOf), FROM_SEED_CHANNELS);
  return ofProject(project, fromProject);
}

function seedOf(value: unknown): Seed {
  const seed = (value ?? {}) as Json;
  return {
    tgId: String(seed.tgId ?? ''),
    username: nameOf(seed.username),
    title: String(seed.title ?? ''),
    participants: isNumber(seed.participants) ? seed.participants : null,
  };
}

/** The window's length in hours, and its exact start in unix seconds. */
function windowOf({ run, stats, meta, project }: Old): CollectionSnapshot['window'] {
  const started = [Date.parse(String(stats.startedAt)), Date.parse(run.created_at)].find(isNumber);
  const hours = hoursOf(stats, meta, project, started);
  const length = hours.origin === 'recorded' ? hours.recorded : hours.origin === 'reconstructed' ? hours.reconstructed : null;
  return {
    hours,
    sinceUnix:
      length === null || started === undefined
        ? unknown
        : reconstructed(Math.floor((started - length * 3600_000) / 1000), FROM_START),
  };
}

function hoursOf(stats: Json, meta: Json, project: Old['project'], started: number | undefined): Value<number> {
  if (isNumber(stats.lookbackHours)) return recorded(stats.lookbackHours);
  const own = project.settings.lookbackHours;
  if (project.unchanged && isNumber(own)) return recorded(own);
  // The digest has the start of the window to the minute, and a window is a whole number of hours.
  const from = Date.parse(String(meta.windowFrom ?? '').replace(' UTC', 'Z').replace(' ', 'T'));
  const exact = started === undefined ? NaN : (started - from) / 3600_000;
  const whole = Math.round(exact);
  if (whole >= 1 && whole <= 24 * 90 && Math.abs(exact - whole) * 60 <= 1) return reconstructed(whole, FROM_DIGEST_WINDOW);
  return ofProject(project, isNumber(own) ? own : undefined);
}

function collectionOf(d: DatabaseSync, old: Old): CollectionSnapshot {
  const setting = (key: string): Value<number> => {
    const value = old.project.settings[key];
    return ofProject(old.project, isNumber(value) ? value : undefined);
  };
  return {
    version: 1,
    walkTopic: topicOf(old)(),
    seeds: seedsOf(d, old),
    window: windowOf(old),
    walk: {
      depth: setting('depth'),
      postsPerChannel: setting('postsPerChannel'),
      maxSimilarPerChannel: setting('maxSimilarPerChannel'),
      maxChannelsTotal: setting('maxChannelsTotal'),
    },
    // Both were only ever in the config file.
    joinCap: unknown,
    gate: { expandMinKeptPosts: unknown, expandMinChannelScore: unknown, gateSamplePosts: unknown },
  };
}

/** Whether Jev was on: from the digest, or else from what only one of on and off can have left behind. */
function jevEnabled(d: DatabaseSync, { run, stats, meta }: Old): Value<boolean> {
  const models = meta.models as Json | undefined;
  if (models && 'jev' in models) return recorded(models.jev !== null);
  const calls = (stats.cost as Json | undefined)?.jevCalls;
  if (isNumber(calls) && calls > 0) return reconstructed(true, "the run's count of Jev requests");
  const verdicts = d
    .prepare('SELECT jev_json FROM selection_posts WHERE selection_id = ? AND jev_json IS NOT NULL')
    .all(run.selection_id)
    .map((row) => object(row.jev_json));
  if (verdicts.some((v) => v.reason === 'jev_error')) return reconstructed(true, 'the verdicts of failed Jev requests');
  // Without Jev every post is kept with full marks and no kind.
  const off = (v: Json) => v.relevance === 1 && v.signal === 1 && v.kind === null && v.keep === true && v.reason === null;
  if (calls === 0 && verdicts.length > 0 && verdicts.every(off)) {
    return reconstructed(false, 'verdicts that all keep the post, and no Jev request');
  }
  return unknown;
}

function selectionOf(d: DatabaseSync, old: Old): SelectionSnapshot {
  const code = <T>(value: T) => reconstructed(value, FROM_CODE);
  const rules = PREFILTER_CODE_UP_TO_0_3_1;
  const model = nameOf((old.stats.models as Json | undefined)?.jev) ?? nameOf((old.meta.models as Json | undefined)?.jev);
  return {
    version: 1,
    criteria: topicOf(old)(),
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    prefilter: {
      minTextLength: unknown,
      minViews: unknown,
      dropForwards: unknown,
      dropLinkOnly: unknown,
      dropAdPatterns: unknown,
      adPatterns: unknown,
      nearDuplicateThreshold: unknown,
      languages: unknown,
      linkOnlyMinLetters: code(rules.linkOnlyMinLetters),
      scriptMinLetters: code(rules.scriptMinLetters),
      scriptMinShare: code(rules.scriptMinShare),
      simhashBits: code(rules.simhashBits),
      shingles: code(rules.shingles),
      languageScripts: code(rules.languageScripts),
    },
    jev: {
      enabled: jevEnabled(d, old),
      model: model === null ? unknown : recorded(model),
      maxCharsPerPost: unknown,
      maxPostsPerRequest: unknown,
      maxCharsPerRequest: unknown,
      askKind: unknown,
    },
  };
}

function oldRun(d: DatabaseSync, run: RunRow): Old {
  const project = d.prepare('SELECT * FROM projects WHERE id = ?').get(run.project_id)!;
  let seeds: unknown;
  try {
    seeds = JSON.parse(String(project.seeds_json));
  } catch {
    seeds = undefined;
  }
  // The digest the run points at, or else its newest one.
  const digest = d
    .prepare('SELECT meta_json FROM digests WHERE run_id = ? ORDER BY id IS ? DESC, created_at DESC, id DESC LIMIT 1')
    .get(run.id, run.digest_id);
  return {
    run,
    stats: object(run.stats_json),
    meta: object(digest?.meta_json),
    project: {
      name: String(project.name),
      brief: object(project.brief_json),
      seeds,
      settings: object(project.settings_json),
      // A change in the same millisecond as the start could have come first or second.
      unchanged: String(project.updated_at) < run.created_at,
    },
  };
}

export const snapshots = {
  apply(d: DatabaseSync): void {
    const setCollection = d.prepare('UPDATE collections SET snapshot = ? WHERE id = ?');
    const setSelection = d.prepare('UPDATE selections SET snapshot = ? WHERE id = ?');
    for (const run of d.prepare('SELECT * FROM runs ORDER BY id').all() as unknown as RunRow[]) {
      const old = oldRun(d, run);
      setCollection.run(JSON.stringify(collectionOf(d, old)), run.collection_id);
      setSelection.run(JSON.stringify(selectionOf(d, old)), run.selection_id);
    }
  },

  /** Every collection and selection has a snapshot that its type accepts. */
  compare(d: DatabaseSync): string[] {
    return (
      [
        ['collections', parseCollectionSnapshot],
        ['selections', parseSelectionSnapshot],
      ] as const
    ).flatMap(([table, parse]) => {
      const bad = d
        .prepare(`SELECT id, snapshot FROM ${table} ORDER BY id`)
        .all()
        .filter((row) => {
          try {
            parse(String(row.snapshot));
            return false;
          } catch {
            return true;
          }
        });
      // Ids only: a snapshot holds the project's words.
      return bad.length === 0 ? [] : [`snapshots of ${table}: ${bad.length} missing or unreadable, for example ${String(bad[0]!.id)}`];
    });
  },

  oldTables: [],
};
