// A page of the posts of a selection, or of a collection without a selection. Newest first; posts of
// one date by their row number, so the order is total and a cursor of (date, row number) is exact.

import {
  DEFAULT_PAGE_SIZE,
  POST_STAGES,
  STAGE_COUNT_KEY,
  type PagePost,
  type PostCounts,
  type PostFilter,
  type PostPage,
  type PostScope,
  type PostStage,
  type StageCounts,
} from '../../shared/postPages.js';
import { readQuery } from '../../shared/searchQuery.js';
import { WITHOUT_ANSWER_REASONS } from '../../shared/verdicts.js';
import type { CommentCount, Reactions } from '../../shared/postCounts.js';
import type { JevVerdict } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';
import { foundPosts, prepareSearch } from './postSearch.js';

export interface Cursor {
  date: number;
  rowId: number;
}

const inList = WITHOUT_ANSWER_REASONS.map((r) => `'${r}'`).join(', ');
const JEV = 'CASE WHEN json_valid(v.jev_json) THEN v.jev_json END';
const STAGE = `CASE
  WHEN v.prefilter = 'drop' THEN 'dropped_prefilter'
  WHEN (${JEV}) IS NULL OR json_extract(${JEV}, '$.reason') IN (${inList}) THEN 'no_answer'
  WHEN json_extract(${JEV}, '$.keep') = 1 THEN 'kept'
  ELSE 'dropped_jev' END`;
const REASON = `CASE WHEN v.prefilter = 'drop' THEN v.prefilter_reason ELSE json_extract(${JEV}, '$.reason') END`;

interface Source {
  from: string;
  /** The stage and reason of a post; NULL for a collection. */
  stage: string;
  reason: string;
  where: string;
  id: string;
}

function sourceOf(scope: PostScope): Source {
  if ('selectionId' in scope) {
    return {
      from: `selections s JOIN collection_posts p ON p.collection_id = s.collection_id
        LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id`,
      stage: STAGE,
      reason: REASON,
      where: 's.id = ?',
      id: scope.selectionId,
    };
  }
  return { from: 'collection_posts p', stage: 'NULL', reason: 'NULL', where: 'p.collection_id = ?', id: scope.collectionId };
}

type Params = (string | number)[];

/** The row numbers of the posts the search finds, as one JSON parameter; undefined when there is no search. */
function search(scope: PostScope, filter: PostFilter): string | undefined {
  const query = readQuery(filter.q ?? '');
  if (query.terms.length === 0) return undefined;
  return JSON.stringify(foundPosts(collectionOf(scope), query));
}

function collectionOf(scope: PostScope): string {
  if ('collectionId' in scope) return scope.collectionId;
  const row = getDb().prepare('SELECT collection_id FROM selections WHERE id = ?').get(scope.selectionId) as Row | undefined;
  return (row?.collection_id as string | undefined) ?? '';
}

function conditions(source: Source, filter: PostFilter, found: string | undefined): { where: string; params: Params } {
  const where = [source.where];
  const params: Params = [source.id];
  const add = (sql: string, value: string | number) => {
    where.push(sql);
    params.push(value);
  };
  if (found !== undefined) add('p.id IN (SELECT value FROM json_each(?))', found);
  if (filter.stage) add(`${source.stage} = ?`, filter.stage);
  if (filter.reason) add(`${source.reason} = ?`, filter.reason);
  if (filter.channel) add('p.channel_tg_id = ?', filter.channel);
  if (filter.from !== undefined) add('p.date >= ?', filter.from);
  if (filter.to !== undefined) add('p.date <= ?', filter.to);
  return { where: where.join(' AND '), params };
}

/**
 * How many posts there are of each channel, stage and reason, within every part of the filter that
 * is not one of these three: the dates, and whatever is added.
 */
function tally(source: Source, filter: PostFilter, found: string | undefined): { channel: string; stage: PostStage | null; reason: string | null; n: number }[] {
  const { stage: _stage, reason: _reason, channel: _channel, ...rest } = filter;
  const { where, params } = conditions(source, rest, found);
  return getDb()
    .prepare(
      `SELECT p.channel_tg_id AS channel, ${source.stage} AS stage, ${source.reason} AS reason, count(*) AS n
       FROM ${source.from} WHERE ${where} GROUP BY 1, 2, 3`,
    )
    .all(...params) as unknown as { channel: string; stage: PostStage | null; reason: string | null; n: number }[];
}

export function emptyStageCounts(): StageCounts {
  return { read: 0, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: 0 };
}

/** Titles of the channels of the collection these posts are of. */
function channelTitles(scope: PostScope): Map<string, { title: string; username: string | null }> {
  const collectionId = 'collectionId' in scope ? '?' : '(SELECT collection_id FROM selections WHERE id = ?)';
  const rows = getDb()
    .prepare(`SELECT tg_id, title, username FROM collection_channels WHERE collection_id = ${collectionId}`)
    .all('collectionId' in scope ? scope.collectionId : scope.selectionId) as Row[];
  return new Map(rows.map((r) => [r.tg_id as string, { title: r.title as string, username: (r.username as string) ?? null }]));
}

export function postCounts(
  scope: PostScope,
  filter: PostFilter,
  found = search(scope, filter),
): { counts: PostCounts; total: number } {
  const rows = tally(sourceOf(scope), filter, found);
  const titles = channelTitles(scope);
  const matches = (row: (typeof rows)[number], ignored?: 'stage' | 'reason' | 'channel') =>
    (ignored === 'stage' || !filter.stage || row.stage === filter.stage) &&
    (ignored === 'reason' || !filter.reason || row.reason === filter.reason) &&
    (ignored === 'channel' || !filter.channel || row.channel === filter.channel);

  const stages = 'selectionId' in scope ? emptyStageCounts() : null;
  const reasons = new Map<string, number>();
  const channels = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    if (stages && row.stage && matches(row, 'stage')) {
      stages[STAGE_COUNT_KEY[row.stage]] += row.n;
      stages.read += row.n;
    }
    if (row.reason && matches(row, 'reason')) reasons.set(row.reason, (reasons.get(row.reason) ?? 0) + row.n);
    if (matches(row, 'channel')) channels.set(row.channel, (channels.get(row.channel) ?? 0) + row.n);
    if (matches(row)) total += row.n;
  }
  return {
    total,
    counts: {
      stages,
      reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
      channels: [...channels]
        .map(([tgId, count]) => ({ tgId, title: titles.get(tgId)?.title ?? tgId, count }))
        .sort((a, b) => b.count - a.count || a.tgId.localeCompare(b.tgId)),
    },
  };
}

export function postPage(scope: PostScope, filter: PostFilter, opts: { after?: Cursor; limit?: number } = {}): PostPage {
  const source = sourceOf(scope);
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
  const found = search(scope, filter);
  if (found === undefined && !opts.after) prepareSearch(collectionOf(scope));
  const { where, params } = conditions(source, filter, found);
  const after = opts.after ? ' AND (p.date < ? OR (p.date = ? AND p.id < ?))' : '';
  if (opts.after) params.push(opts.after.date, opts.after.date, opts.after.rowId);
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.date, p.text, p.views, p.forwards, p.is_forward, p.comments, p.reactions_json,
         ${source.stage} AS stage, ${source.reason} AS reason, ${'selectionId' in scope ? 'v.jev_json' : 'NULL'} AS jev_json
       FROM ${source.from} WHERE ${where}${after} ORDER BY p.date DESC, p.id DESC LIMIT ?`,
    )
    .all(...params, limit + 1) as Row[];
  const titles = channelTitles(scope);
  const page = rows.slice(0, limit);
  const last = rows.length > limit ? page[page.length - 1] : undefined;
  return {
    posts: page.map((r) => toPost(r, titles)),
    next: last ? `${last.date}_${last.id}` : null,
    ...postCounts(scope, filter, found),
  };
}

function toPost(r: Row, titles: ReturnType<typeof channelTitles>): PagePost {
  const channelTgId = r.channel_tg_id as string;
  const channel = titles.get(channelTgId);
  const msgId = r.msg_id as number;
  const stage = r.stage as PostStage | null;
  return {
    channelTgId,
    channelTitle: channel?.title ?? channelTgId,
    msgId,
    date: r.date as number,
    text: r.text as string,
    views: r.views as number,
    forwards: r.forwards as number,
    isForward: Boolean(r.is_forward),
    comments: (r.comments as CommentCount | null) ?? 'unknown',
    reactions: json<Reactions>(r.reactions_json, 'unknown'),
    url: channel?.username
      ? `https://t.me/${channel.username}/${msgId}`
      : `https://t.me/c/${channelTgId.replace(/^-100/, '')}/${msgId}`,
    verdict: stage && POST_STAGES.includes(stage)
      ? { stage, reason: (r.reason as string) ?? null, jev: json<JevVerdict | null>(r.jev_json, null) }
      : null,
  };
}
