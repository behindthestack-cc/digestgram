// A page of the posts of a selection, or of a collection without a selection. Newest first; posts of
// one date by their row number, so the order is total and a cursor of (date, row number) is exact.

import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_PAGE_SIZE,
  GROUP_COUNT_KEY,
  STAGE_COUNT_KEY,
  type CompareGroup,
  type GroupCounts,
  type FilterCounts,
  type PagePost,
  type PostFilter,
  type PostOutcomes,
  type PostPage,
  type PostScope,
  type PostStage,
  type PostVerdict,
  type StageCounts,
} from '../../shared/postPages.js';
import { readQuery } from '../../shared/searchQuery.js';
import { WITHOUT_ANSWER_REASONS } from '../../shared/verdicts.js';
import type { CommentCount, Reactions } from '../../shared/postCounts.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import type { SideVerdict } from '../../shared/combine.js';
import { getDb, json, type Row } from '../sqlite.js';
import { selectionStatus } from './parts.js';
import { isMerged, originsOfPosts } from './merged.js';
import { originOfSides, sidesOfPosts } from './combined.js';
import { originRepeats } from './originRepeats.js';
import { originSql, placesOf, type OriginSql } from './origins.js';
import { hasOrigin, NO_ORIGIN, originValue, type OriginCount } from '../../shared/origin.js';
import { foundPosts, prepareSearch } from './postSearch.js';
import { postUrl } from './posts.js';
import { selectionRecord } from './selections.js';

export interface Cursor {
  date: number;
  rowId: number;
}

const inList = WITHOUT_ANSWER_REASONS.map((r) => `'${r}'`).join(', ');
/** Where the selection behind the verdict row `v` left a post. */
export const stageOf = (v: string) => `CASE
  WHEN ${v}.prefilter = 'drop' THEN 'dropped_prefilter'
  WHEN json_valid(${v}.jev_json) IS NOT 1 THEN 'no_answer'
  WHEN json_extract(${v}.jev_json, '$.reason') IN (${inList}) THEN 'no_answer'
  WHEN json_extract(${v}.jev_json, '$.keep') = 1 THEN 'kept'
  ELSE 'dropped_jev' END`;
const reasonOf = (v: string) => `CASE
  WHEN ${v}.prefilter = 'drop' THEN ${v}.prefilter_reason
  WHEN json_valid(${v}.jev_json) THEN json_extract(${v}.jev_json, '$.reason') END`;
const GROUP = `CASE
  WHEN p.stage_1 = 'no_answer' OR p.stage_2 = 'no_answer' THEN 'no_answer'
  WHEN p.stage_1 = 'kept' AND p.stage_2 = 'kept' THEN 'both'
  WHEN p.stage_1 = 'kept' THEN 'only_first'
  WHEN p.stage_2 = 'kept' THEN 'only_second'
  ELSE 'neither' END`;
const verdictsOf = (s: string, v: string) => `LEFT JOIN selection_posts ${v} ON ${v}.selection_id = ${s}.id AND ${v}.post_id = p.id`;

interface Source {
  from: string;
  /**
   * The part of the list a post is in: its stage in a selection, its group between two; NULL for a
   * collection.
   */
  part: string;
  /** The reason of a post, and the second selection's where two are compared. */
  reasons: [string, string];
  /** What else to read of each post. */
  columns: string;
  where: string;
  ids: (Id | number)[];
  /** Null where posts have no origin (#162), and where two selections are compared. */
  origin?: OriginSql | null;
}

/** `only` limits two selections compared to these posts, so that no other verdict is read. */
function sourceOf(scope: PostScope, only?: number[]): Source {
  if ('selectionId' in scope) {
    return {
      from: `selections s JOIN collection_posts p ON p.collection_id = s.collection_id ${verdictsOf('s', 'v')}`,
      part: stageOf('v'),
      reasons: [reasonOf('v'), 'NULL'],
      columns: 'v.jev_json',
      where: 's.id = ?',
      ids: [scope.selectionId],
      // A combination writes every verdict itself, so it is read as text: working out the stage once more is slow.
      origin: originSql({ selectionId: scope.selectionId, kept: `instr(v.jev_json, '"keep":true') > 0` }),
    };
  }
  if ('compare' in scope) {
    // Each post with both verdicts, read once. The LIMIT keeps SQLite from merging this into the
    // query around it, which would work out every stage again wherever the group is asked for.
    return {
      from: `(SELECT p.*, ${stageOf('v')} AS stage_1, ${stageOf('w')} AS stage_2, ${reasonOf('v')} AS reason_1,
          ${reasonOf('w')} AS reason_2, v.jev_json AS jev_1, w.jev_json AS jev_2
        FROM selections s JOIN selections t ON t.collection_id = s.collection_id
        JOIN collection_posts p ON p.collection_id = s.collection_id ${verdictsOf('s', 'v')} ${verdictsOf('t', 'w')}
        WHERE s.id = ? AND t.id = ?${only ? ` AND p.id IN (${only.map(() => '?').join(', ') || 'NULL'})` : ''} LIMIT -1) p`,
      part: GROUP,
      reasons: ['p.reason_1', 'p.reason_2'],
      columns: 'p.jev_1 AS jev_json, p.jev_2 AS jev_json_2, p.stage_1, p.stage_2',
      where: '1',
      ids: [...scope.compare, ...(only ?? [])],
    };
  }
  return {
    from: 'collection_posts p',
    part: 'NULL',
    reasons: ['NULL', 'NULL'],
    columns: 'NULL AS jev_json',
    where: `p.collection_id = ?${scope.only ? ' AND p.id IN (SELECT value FROM json_each(?))' : ''}`,
    ids: [scope.collectionId, ...(scope.only ? [JSON.stringify(scope.only)] : [])],
    origin: originSql(scope),
  };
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
  const selectionId = 'selectionId' in scope ? scope.selectionId : scope.compare[0];
  return selectionRecord(selectionId)?.collectionId ?? '';
}

function conditions(source: Source, filter: PostFilter, found?: string): { where: string; params: Params } {
  const where = [source.where];
  const params: Params = [...source.ids];
  const add = (sql: string, ...values: Params) => {
    where.push(sql);
    params.push(...values);
  };
  if (found !== undefined) add('p.id IN (SELECT value FROM json_each(?))', found);
  const part = filter.stage ?? filter.group;
  if (part) add(`${source.part} = ?`, part);
  if (filter.reason) add(`(${source.reasons[0]} = ? OR ${source.reasons[1]} = ?)`, filter.reason, filter.reason);
  if (filter.channel) add('p.channel_tg_id = ?', filter.channel);
  if (filter.from !== undefined) add('p.date >= ?', filter.from);
  if (filter.to !== undefined) add('p.date <= ?', filter.to);
  return { where: where.join(' AND '), params };
}

interface Tally {
  channel: string;
  part: PostStage | CompareGroup | null;
  reason: string | null;
  other: string | null;
  /** The places of its origins, as `placesOf` reads them. */
  origin: string | null;
  n: number;
}

type PostTally = Tally & { id: number; date: number };

/**
 * How many posts there are of each channel, part and reason, within every part of the filter that
 * is not one of these three: the dates, and whatever is added.
 */
function tally(source: Source, filter: PostFilter, found: string | undefined): Tally[];
/** Post by post, newest first. */
function tally(source: Source, filter: PostFilter, found: string | undefined, each: 'post'): PostTally[];
function tally(source: Source, filter: PostFilter, found: string | undefined, each?: 'post'): Tally[] {
  const { stage: _stage, group: _group, reason: _reason, channel: _channel, origin: _origin, ...rest } = filter;
  const { where, params } = conditions(source, rest, found);
  return getDb()
    .prepare(
      `SELECT p.channel_tg_id AS channel, ${source.part} AS part, ${source.reasons[0]} AS reason, ${source.reasons[1]} AS other, ${source.origin?.column ?? 'NULL'} AS origin,
         ${each ? '1 AS n, p.id, p.date' : 'count(*) AS n'}
       FROM ${source.from} WHERE ${where} ${each ? 'ORDER BY p.date DESC, p.id DESC' : 'GROUP BY 1, 2, 3, 4, 5'}`,
    )
    .all(...params) as unknown as Tally[];
}

const emptyGroupCounts = (): GroupCounts => ({ read: 0, both: 0, onlyFirst: 0, onlySecond: 0, withoutAnswer: 0, neither: 0 });

export function emptyStageCounts(): StageCounts {
  return { read: 0, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 0, kept: 0 };
}

function addToStage(counts: StageCounts, stage: PostStage, n: number): void {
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

  const source = sourceOf({ selectionId });
  const { where, params } = conditions(source, {});
  const rows = getDb()
    .prepare(`SELECT ${source.part} AS stage, count(*) AS n FROM ${source.from} WHERE ${where} GROUP BY 1`)
    .all(...params) as unknown as { stage: PostStage; n: number }[];
  const counts = emptyStageCounts();
  for (const { stage, n } of rows) addToStage(counts, stage, n);
  const status = selectionStatus(selectionId);
  if (status === 'finished' || status === 'incomplete') made.set(selectionId, counts);
  return counts;
}

/** Titles of the channels of the collection these posts are of. */
function channelTitles(scope: PostScope): Map<string, { title: string; username: string | null }> {
  const collectionId = 'collectionId' in scope ? '?' : '(SELECT collection_id FROM selections WHERE id = ?)';
  const id = 'collectionId' in scope ? scope.collectionId : 'selectionId' in scope ? scope.selectionId : scope.compare[0];
  const rows = getDb()
    .prepare(`SELECT tg_id, title, username FROM collection_channels WHERE collection_id = ${collectionId}`)
    .all(id) as Row[];
  return new Map(rows.map((r) => [r.tg_id as string, { title: r.title as string, username: (r.username as string) ?? null }]));
}

/** Whether a post, or a number of like posts, passes the filter; `ignored` leaves choices of it open. */
function matcher(filter: PostFilter) {
  const part = filter.stage ?? filter.group;
  return (row: Tally, ...ignored: ('part' | 'reason' | 'channel' | 'origin')[]) =>
    (ignored.includes('origin') || filter.origin === undefined || hasOrigin(placesOf(row.origin), filter.origin)) &&
    (ignored.includes('part') || !part || row.part === part) &&
    (ignored.includes('reason') || !filter.reason || row.reason === filter.reason || row.other === filter.reason) &&
    (ignored.includes('channel') || !filter.channel || row.channel === filter.channel);
}

function outcomes(scope: PostScope, rows: Tally[]): PostOutcomes {
  const stages = 'selectionId' in scope ? emptyStageCounts() : null;
  const groups = 'compare' in scope ? emptyGroupCounts() : null;
  const reasons = new Map<string, number>();
  for (const row of rows) {
    if (row.part && stages) addToStage(stages, row.part as PostStage, row.n);
    if (row.part && groups) {
      groups[GROUP_COUNT_KEY[row.part as CompareGroup]] += row.n;
      groups.read += row.n;
    }
    // A post that two selections left out for one reason counts once under it.
    for (const reason of new Set([row.reason, row.other])) if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + row.n);
  }
  return {
    stages,
    ...(groups ? { groups } : {}),
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
  };
}

export function postCounts(
  scope: PostScope,
  filter: PostFilter,
  found = search(scope, filter),
  rows: Tally[] = tally(sourceOf(scope), filter, found),
): { counts: FilterCounts; total: number } {
  const titles = channelTitles(scope);
  const origins = sourceOf(scope).origin;
  const matches = matcher(origins ? filter : { ...filter, origin: undefined });
  const channels = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    if (matches(row, 'channel')) channels.set(row.channel, (channels.get(row.channel) ?? 0) + row.n);
    if (matches(row)) total += row.n;
  }
  const repeats = origins && 'selectionId' in scope ? originRepeats(scope.selectionId) : null;
  return {
    total,
    counts: {
      ...outcomes(scope, rows.filter((row) => matches(row, 'part'))),
      reasons: outcomes(scope, rows.filter((row) => matches(row, 'reason'))).reasons,
      ...(origins ? { origins: originCounts(origins, rows.filter((row) => matches(row, 'origin'))) } : {}),
      ...(repeats ? { originRepeats: repeats } : {}),
      channels: [...channels]
        .map(([tgId, count]) => ({ tgId, title: titles.get(tgId)?.title ?? tgId, count }))
        .sort((a, b) => b.count - a.count || a.tgId.localeCompare(b.tgId)),
      matching:
        found === undefined || 'collectionId' in scope ? null : outcomes(scope, rows.filter((row) => matches(row, 'part', 'reason'))),
    },
  };
}

/** A post of several origins counts under each, so the lines can add up to more than the whole. */
function originCounts(origins: OriginSql, rows: Tally[]): OriginCount[] {
  const counts = new Array<number>(origins.names.length).fill(0);
  let none = 0;
  for (const row of rows) {
    const places = placesOf(row.origin);
    for (const place of places) counts[place]! += row.n;
    if (places.length === 0) none += row.n;
  }
  const withNone = origins.of === 'sides';
  return [
    ...origins.names.map((name, i) => ({ value: originValue(i), name, count: counts[i]! })),
    ...(withNone ? [{ value: NO_ORIGIN, name: NO_ORIGIN, count: none }] : []),
  ];
}

/** The rows of the posts that match, newest first, as many as `limit`. */
function postRows(source: Source, filter: PostFilter, found: string | undefined, after: Cursor | undefined, limit: number): Row[] {
  const { where, params } = conditions(source, filter, found);
  const past = after ? ' AND (p.date < ? OR (p.date = ? AND p.id < ?))' : '';
  if (after) params.push(after.date, after.date, after.rowId);
  return getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.date, p.text, p.views, p.forwards, p.is_forward, p.comments, p.reactions_json,
         ${source.part} AS part, ${source.reasons[0]} AS reason, ${source.reasons[1]} AS reason_2, ${source.columns}
       FROM ${source.from} WHERE ${where}${past} ORDER BY p.date DESC, p.id DESC LIMIT ?`,
    )
    .all(...params, limit) as Row[];
}

export function postPage(scope: PostScope, filter: PostFilter, opts: { after?: Cursor; limit?: number } = {}): PostPage {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
  const found = search(scope, filter);
  if (found === undefined && !opts.after) prepareSearch(collectionOf(scope));
  let rows: Row[];
  let tallied: Tally[] | undefined;
  // Working out two selections' verdicts, or a post's origins, for every post is the slow part, so
  // where a list is narrowed by them it is done once: the page is picked from what is counted, and
  // only its own posts are read again.
  if ('compare' in scope || (filter.origin !== undefined && sourceOf(scope).origin)) {
    const all = tally(sourceOf(scope), filter, found, 'post');
    const matches = matcher(filter);
    const { after } = opts;
    const ids = all
      .filter((r) => matches(r) && (!after || r.date < after.date || (r.date === after.date && r.id < after.rowId)))
      .slice(0, limit + 1)
      .map((r) => r.id);
    rows =
      'compare' in scope
        ? postRows(sourceOf(scope, ids), {}, undefined, undefined, limit + 1)
        : postRows(sourceOf(scope), {}, JSON.stringify(ids), undefined, limit + 1);
    tallied = all;
  } else {
    rows = postRows(sourceOf(scope), filter, found, opts.after, limit + 1);
  }
  const titles = channelTitles(scope);
  const page = rows.slice(0, limit);
  const last = rows.length > limit ? page[page.length - 1] : undefined;
  const originsFor = originsOfPage(scope, collectionOf(scope), page);
  return {
    posts: page.map((r) => ({ ...toPost(r, titles), ...originsFor(r) })),
    next: last ? `${last.date}_${last.id}` : null,
    ...postCounts(scope, filter, found, tallied),
  };
}

function toPost(r: Row, titles: ReturnType<typeof channelTitles>): PagePost {
  const channelTgId = r.channel_tg_id as string;
  const channel = titles.get(channelTgId);
  const msgId = r.msg_id as number;
  const verdict = (stage: unknown, reason: unknown, jev: unknown): PostVerdict => ({
    stage: stage as PostStage,
    reason: (reason as string) ?? null,
    jev: json<JevVerdict | null>(jev, null),
  });
  const part = r.part as string | null;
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
    url: postUrl(channel?.username, channelTgId, msgId),
    // Of two selections, `part` is a group, and each selection's stage is read on its own.
    verdict: part && !r.stage_1 ? verdict(part, r.reason, r.jev_json) : null,
    ...(r.stage_1
      ? {
          compared: {
            group: part as CompareGroup,
            first: verdict(r.stage_1, r.reason, r.jev_json),
            second: verdict(r.stage_2, r.reason_2, r.jev_json_2),
          },
        }
      : {}),
  };
}

/**
 * What a post of a page carries of where it came from: in a combined selection (#160) the sides
 * that kept it, with what each said of it, and the parts of its merged collection beside them; else
 * the parts of a merged collection (#159).
 */
function originsOfPage(scope: PostScope, collectionId: Id, page: Row[]): (r: Row) => Partial<PagePost> {
  const ids = page.map((r) => Number(r.id));
  const sides = 'selectionId' in scope ? sidesOfPosts(scope.selectionId, ids) : new Map<number, SideVerdict[]>();
  const parts = isMerged(collectionId) ? originsOfPosts(collectionId, ids) : null;
  return (r) => {
    const part = parts?.get(Number(r.id));
    const said = sides.get(Number(r.id));
    const own = said ? originOfSides(said) : part;
    const extra = part?.edited || own?.edited ? { edited: true as const } : {};
    if (!said) return part ? { origins: part.names, ...extra } : {};
    // Only a post of the combination has origins; what each side said of it stands beside every post.
    const kept = r.part === 'kept' ? own!.names : [];
    return { ...(kept.length ? { origins: kept } : {}), sides: said, ...(part ? { parts: part.names } : {}), ...extra };
  };
}
