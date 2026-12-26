// The posts of a selection: where each one ended up, how many ended up where, and the posts themselves.
// Imports only the database layer and src/shared.

import type { DatabaseSync } from 'node:sqlite';
import { STAGE_COUNT_KEY, type PostStage, type StageCounts } from '../../shared/postPages.js';
import type { CommentCount, Reactions } from '../../shared/postCounts.js';
import type { Id, JevVerdict, LlmVerdict, PostRecord } from '../../shared/types.js';
import { WITHOUT_ANSWER_REASONS } from '../../shared/verdicts.js';
import { getDb, json, type Row } from '../sqlite.js';
import { selectionStatus } from './parts.js';
import { postUrl } from './posts.js';

const inList = WITHOUT_ANSWER_REASONS.map((r) => `'${r}'`).join(', ');
/** Where the selection behind the verdict row `v` left a post. */
export const stageOf = (v: string) => `CASE
  WHEN ${v}.prefilter = 'drop' THEN 'dropped_prefilter'
  WHEN json_valid(${v}.jev_json) IS NOT 1 THEN 'no_answer'
  WHEN json_extract(${v}.jev_json, '$.reason') IN (${inList}) THEN 'no_answer'
  WHEN json_extract(${v}.jev_json, '$.keep') = 1 THEN 'kept'
  ELSE 'dropped_jev' END`;

export function emptyStageCounts(): StageCounts {
  return { read: 0, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: 0 };
}

export function addToStage(counts: StageCounts, stage: PostStage, n: number): void {
  counts[STAGE_COUNT_KEY[stage]] += n;
  counts.read += n;
}

/**
 * The stage counts of the selections that are made, for each open database. Such a selection never
 * changes (ADR 0003), and a project page asks for those of all its selections at once.
 */
const madeStageCounts = new WeakMap<DatabaseSync, Map<Id, StageCounts>>();

/** Drops what is kept in memory of selections that were deleted. */
export function forgetSelectionCounts(selectionIds: Id[]): void {
  for (const id of selectionIds) madeStageCounts.get(getDb())?.delete(id);
}

/** All posts of a selection by stage: the same as the `stages` of `postCounts` without a filter. */
export function stageCounts(selectionId: Id): StageCounts {
  const made = madeStageCounts.get(getDb()) ?? new Map<Id, StageCounts>();
  madeStageCounts.set(getDb(), made);
  const known = made.get(selectionId);
  if (known) return known;

  // The verdicts are read in the order they are stored; joined to every post, each one is looked up,
  // which takes several times as long on a large collection.
  const rows = getDb()
    .prepare(`SELECT ${stageOf('v')} AS stage, count(*) AS n FROM selection_posts v WHERE v.selection_id = ? GROUP BY 1`)
    .all(selectionId) as unknown as { stage: PostStage; n: number }[];
  const counts = emptyStageCounts();
  for (const { stage, n } of rows) addToStage(counts, stage, n);
  const all = getDb()
    .prepare('SELECT count(*) AS n FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id WHERE s.id = ?')
    .get(selectionId) as Row;
  // A post without a verdict was never judged.
  addToStage(counts, 'no_answer', Number(all.n) - counts.read);
  const status = selectionStatus(selectionId);
  if (status === 'finished' || status === 'incomplete') made.set(selectionId, counts);
  return counts;
}

/**
 * How many posts Jev was asked about and gave no answer on, whatever the prefilter said; a stored
 * verdict that can't be read is no answer. This is narrower than `withoutAnswer` of `stageCounts`, which
 * also counts posts that Jev was never asked about.
 */
export function jevGaveNoAnswer(selectionId: Id): number {
  const row = getDb()
    .prepare(
      `SELECT count(*) AS n FROM selection_posts WHERE selection_id = ? AND jev_json IS NOT NULL
       AND CASE WHEN json_valid(jev_json) THEN json_extract(jev_json, '$.reason') IN (${inList}) ELSE 1 END`,
    )
    .get(selectionId) as Row;
  return Number(row.n);
}

function rowToPost(r: Row): PostRecord {
  const username = (r.channel_username as string) ?? null;
  const msgId = r.msg_id as number;
  return {
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    channelTitle: (r.channel_title as string) ?? undefined,
    channelUsername: username,
    msgId,
    date: r.date as number,
    text: r.text as string,
    views: r.views as number,
    forwards: r.forwards as number,
    isForward: Boolean(r.is_forward),
    hasMedia: Boolean(r.has_media),
    links: json<string[]>(r.links_json, []),
    comments: (r.comments as CommentCount | null) ?? 'unknown',
    reactions: json<Reactions>(r.reactions_json, 'unknown'),
    url: postUrl(username, r.channel_tg_id as string, msgId),
    prefilter: r.prefilter as 'keep' | 'drop',
    prefilterReason: (r.prefilter_reason as string) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
    llm: json<LlmVerdict | null>(r.llm_json, null),
  };
}

/**
 * The posts of a selection's collection with the verdicts of that selection, newest first: all of
 * them unless `limit` is given. A limit drops the oldest posts silently. A post the selection has
 * not judged counts as kept by the prefilter, with no reason and no Jev verdict. The filter verdicts
 * are those of `analysisId`; without it no post has one. `keys` are the `channel:message` names of
 * the posts to read.
 */
export function listPosts(
  selectionId: Id,
  opts: { stage?: 'all' | 'prefilter' | 'jev' | 'llm'; channelTgId?: string; limit?: number; analysisId?: Id; ids?: number[]; keys?: string[] } = {},
): PostRecord[] {
  const prefilter = "COALESCE(v.prefilter, 'keep')";
  const where: string[] = ['s.id = ?'];
  const params: (string | number)[] = [opts.analysisId ?? '', selectionId];
  if (opts.stage === 'prefilter') where.push(`${prefilter} = 'keep'`);
  if (opts.stage === 'jev') {
    // Picked from the verdicts alone, so that only the surviving posts are looked up.
    where.push(`p.id IN (SELECT w.post_id FROM selection_posts w WHERE w.selection_id = ? AND ${stageOf('w')} = 'kept')`);
    params.push(selectionId);
  }
  if (opts.stage === 'llm') where.push("f.llm_json IS NOT NULL AND json_extract(f.llm_json, '$.keep') = 1");
  if (opts.channelTgId) {
    where.push('p.channel_tg_id = ?');
    params.push(opts.channelTgId);
  }
  if (opts.ids) {
    where.push(`p.id IN (${opts.ids.map(() => '?').join(', ') || 'NULL'})`);
    params.push(...opts.ids);
  }
  if (opts.keys) {
    where.push("(p.channel_tg_id || ':' || p.msg_id) IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(opts.keys));
  }
  if (opts.limit !== undefined) params.push(opts.limit);
  // Posts of one date: in one channel's list by message number, except at the stages 'prefilter' and
  // 'jev'. There and in a whole collection the prefilter's drops come first, then the order in which
  // the posts were read. The indexes of earlier releases gave this order.
  const byMessage = opts.channelTgId && opts.stage !== 'prefilter' && opts.stage !== 'jev';
  const tieBreak = byMessage ? 'p.msg_id' : `${prefilter}, p.id`;
  const rows = getDb()
    .prepare(
      `SELECT p.*, ${prefilter} AS prefilter, v.prefilter_reason, v.jev_json, f.llm_json,
         c.title AS channel_title, c.username AS channel_username
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       LEFT JOIN filter_verdicts f ON f.analysis_id = ? AND f.post_id = p.id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.date DESC, ${tieBreak}
       ${opts.limit === undefined ? '' : 'LIMIT ?'}`,
    )
    .all(...params) as Row[];
  return rows.map(rowToPost);
}

/** The ids of the surviving posts, in the order `listPosts` gives them. */
export function survivingPostIds(selectionId: Id): number[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
       WHERE s.id = ? AND p.id IN (SELECT w.post_id FROM selection_posts w WHERE w.selection_id = ? AND ${stageOf('w')} = 'kept')
       ORDER BY p.date DESC, p.id`,
    )
    .all(selectionId, selectionId) as Row[];
  return rows.map((r) => Number(r.id));
}

/** What a reader gets of these posts, in the order of `ids`. */
export function readablePosts(ids: number[]): Pick<PostRecord, 'id' | 'channelTgId' | 'channelTitle' | 'msgId' | 'date' | 'text'>[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.date, p.text, c.title AS channel_title
       FROM json_each(?) j
       JOIN collection_posts p ON p.id = j.value
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       ORDER BY j.key`,
    )
    .all(JSON.stringify(ids)) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    channelTitle: (r.channel_title as string) ?? undefined,
    msgId: r.msg_id as number,
    date: r.date as number,
    text: r.text as string,
  }));
}
