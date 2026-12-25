import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  collectionV1,
  reconstructed,
  recorded,
  selectionV1,
  unknown,
  type CollectionV1,
  type SelectionV1,
  type Value,
} from './snapshot.js';
import type { Seed } from '../shared/types.js';

/**
 * The snapshots of the runs that releases up to 0.3.1 stored (see conversionTo1.ts). What a run or
 * its digest stored is recorded, what can be worked out is reconstructed, the rest is unknown.
 * The project counts as the run's own only if it was not changed since before the run started.
 * The config file as it is now says nothing about an old run, and neither does the clock: nothing
 * here reads either, so converting a database twice gives the same snapshots.
 *
 * It is frozen with the conversion: what those releases did is written out here and not taken from
 * the pipeline, because later versions change theirs and still convert such a database.
 */

/** The numbers and lists in the prefilter of every release up to 0.3.1. */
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
const FROM_GATE_REASON = 'the reason stored with a gated-out channel';
const FROM_JOIN_CAP_REASON = 'the channels expanded before the join cap was reached';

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

/**
 * A time as the releases wrote it, in milliseconds: `2025-04-12T09:00:00.000Z`, or
 * `2025-04-12 09:00 UTC` in a digest. Any other would be read in the time zone of the machine.
 */
function utc(text: unknown): number | undefined {
  const [, day, time] = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(?:Z| UTC)$/.exec(String(text)) ?? [];
  const ms = Date.parse(`${day}T${time}Z`);
  return isNumber(ms) ? ms : undefined;
}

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

/** The keys of a brief that decide what Jev saw. */
const oldBrief = z.object({
  topicStatement: z.string().nullish(),
  description: z.string().nullish(),
  coverage: z.array(z.string()).nullish(),
  filterRules: z.array(z.string()).nullish(),
  exclusions: z.array(z.string()).nullish(),
});

/**
 * The topic statement, coverage and filter rules, as the releases read them from a brief. Undefined
 * for an empty brief and for one that holds something else than text: nobody can say what it asked.
 */
function briefFieldsOf({ name, brief }: Old['project']) {
  const { data } = oldBrief.safeParse(brief);
  if (!data || Object.keys(brief).length === 0) return undefined;
  return {
    topicStatement: data.topicStatement?.trim() || data.description?.trim() || `Posts from the Telegram bubble "${name}"`,
    coverage: (data.coverage ?? []).map((item) => item.trim()).filter(Boolean),
    filterRules: (data.filterRules ?? data.exclusions ?? []).filter(Boolean),
  };
}

/** What the walk and the selection of an old run asked for: both were the brief's. */
function topicOf({ meta, project }: Old): CollectionV1['walkTopic'] {
  const brief = briefFieldsOf(project);
  const statement = nameOf(meta.topicStatement);
  return {
    // Every release has stored the topic statement it used with its digest.
    topicStatement: statement === null ? ofProject(project, brief?.topicStatement) : recorded(statement),
    coverage: ofProject(project, brief?.coverage),
    filterRules: ofProject(project, brief?.filterRules),
  };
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
function windowOf({ run, stats, meta, project }: Old): CollectionV1['window'] {
  const started = utc(stats.startedAt) ?? utc(run.created_at);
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
  // A run can have a window of its own since 0.3.0, which has stored the window of every run from
  // the start. A run without one is older, and older ones always took the project's.
  const own = project.settings.lookbackHours;
  if (project.unchanged && isNumber(own)) return recorded(own);
  // The digest has the start of the window to the minute, and a window is a whole number of hours.
  const from = utc(meta.windowFrom);
  const exact = started === undefined || from === undefined ? NaN : (started - from) / 3600_000;
  const whole = Math.round(exact);
  if (whole >= 1 && whole <= 24 * 90 && Math.abs(exact - whole) * 60 <= 1) return reconstructed(whole, FROM_DIGEST_WINDOW);
  return ofProject(project, isNumber(own) ? own : undefined);
}

/**
 * The gate's thresholds and the join cap were only ever in the config file, but a channel that
 * was not expanded because of one of them says so in its reason. None names the gate sample's size.
 */
function limitsOf(d: DatabaseSync, { run }: Old): Pick<CollectionV1, 'joinCap' | 'gate'> {
  const channels = d.prepare('SELECT status, reason FROM collection_channels WHERE collection_id = ? ORDER BY rowid').all(run.collection_id);
  const reasons = channels.filter((c) => c.status === 'gated_out').map((c) => String(c.reason));
  const threshold = (pattern: RegExp): Value<number> => {
    const named = reasons.map((reason) => Number(pattern.exec(reason)?.[1])).find(isNumber);
    return named === undefined ? unknown : reconstructed(named, FROM_GATE_REASON);
  };
  return {
    // Every expanded channel counted towards the cap, and nothing else did.
    joinCap: reasons.includes('join cap reached')
      ? reconstructed(channels.filter((c) => c.status === 'expanded').length, FROM_JOIN_CAP_REASON)
      : unknown,
    gate: {
      expandMinKeptPosts: threshold(/^only \d+ surviving post\(s\), needs (\S+)$/),
      expandMinChannelScore: threshold(/^score \S+ below (\S+)$/),
      gateSamplePosts: unknown,
    },
  };
}

function collectionOf(d: DatabaseSync, old: Old): CollectionV1 {
  const setting = (key: string): Value<number> => {
    const value = old.project.settings[key];
    return ofProject(old.project, isNumber(value) ? value : undefined);
  };
  return {
    version: 1,
    walkTopic: topicOf(old),
    seeds: seedsOf(d, old),
    window: windowOf(old),
    walk: {
      depth: setting('depth'),
      postsPerChannel: setting('postsPerChannel'),
      maxSimilarPerChannel: setting('maxSimilarPerChannel'),
      maxChannelsTotal: setting('maxChannelsTotal'),
    },
    ...limitsOf(d, old),
  };
}

/** Whether Jev was on: from the digest, or else from what only one of on and off can have left behind. */
function jevEnabled(d: DatabaseSync, { run, stats, meta }: Old): Value<boolean> {
  // Every release has stored Jev's model with the digest, and null when Jev was off.
  const model = (meta.models as Json | undefined)?.jev;
  if (model === null || nameOf(model) !== null) return recorded(model !== null);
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

function selectionOf(d: DatabaseSync, old: Old): SelectionV1 {
  const code = <T>(value: T) => reconstructed(value, FROM_CODE);
  const rules = PREFILTER_CODE_UP_TO_0_3_1;
  const model = nameOf((old.stats.models as Json | undefined)?.jev) ?? nameOf((old.meta.models as Json | undefined)?.jev);
  return {
    version: 1,
    criteria: topicOf(old),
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
        ['collections', collectionV1],
        ['selections', selectionV1],
      ] as const
    ).flatMap(([table, schema]) => {
      const bad = d
        .prepare(`SELECT id, snapshot FROM ${table} ORDER BY id`)
        .all()
        .filter((row) => {
          try {
            schema.parse(JSON.parse(String(row.snapshot)));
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
