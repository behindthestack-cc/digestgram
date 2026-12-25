// The query string of a list of posts.

import { COMPARE_GROUPS, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, POST_STAGES, type CompareGroup, type PostFilter, type PostStage } from '../../shared/postPages.js';
import type { Cursor } from '../db/postPages.js';

type Query = Record<string, unknown>;

export type ParsedPostQuery =
  | { ok: true; filter: PostFilter; after: Cursor | undefined; limit: number }
  | { ok: false; error: string };

/** `list` says what the posts are of, and so which verdicts there are to filter by. */
export function parsePostQuery(query: Query, list: 'selection' | 'compare' | 'collection'): ParsedPostQuery {
  const given = (name: string): string | undefined => {
    const v = query[name];
    return v === undefined || v === '' ? undefined : String(v);
  };
  const bad = (error: string): ParsedPostQuery => ({ ok: false, error });
  const filter: PostFilter = {};

  const stage = given('stage');
  const reason = given('reason');
  const group = given('group');
  if (list === 'collection' && (stage || reason)) return bad('A collection has no verdicts, so it can\'t be filtered by stage or reason.');
  if (list === 'compare' && stage) return bad('Two selections have no stage of their own. Filter by group.');
  if (list !== 'compare' && group) return bad('Only two selections compared have groups.');
  if (group) {
    if (!(COMPARE_GROUPS as readonly string[]).includes(group)) return bad(`Unknown group. Use one of: ${COMPARE_GROUPS.join(', ')}.`);
    filter.group = group as CompareGroup;
  }
  if (stage) {
    if (!(POST_STAGES as readonly string[]).includes(stage)) return bad(`Unknown stage. Use one of: ${POST_STAGES.join(', ')}.`);
    filter.stage = stage as PostStage;
  }
  if (reason) {
    // Old data holds codes that no version writes any more, so any code is a reason; other text is not.
    if (!/^[a-z0-9_]{1,40}$/.test(reason)) return bad('A reason is a code such as "too_short".');
    filter.reason = reason;
  }
  const origin = given('origin');
  if (origin) {
    if (!/^(none|\d{1,3})$/.test(origin)) return bad('An origin is the place of its name, or "none".');
    filter.origin = origin;
  }
  const q = given('q');
  if (q) filter.q = q;
  const channel = given('channel');
  if (channel) filter.channel = channel;
  for (const name of ['from', 'to'] as const) {
    const value = given(name);
    if (value === undefined) continue;
    if (!/^\d{1,12}$/.test(value)) return bad(`"${name}" must be a time in whole seconds since 1970.`);
    filter[name] = Number(value);
  }

  const limitText = given('limit');
  const limit = limitText === undefined ? DEFAULT_PAGE_SIZE : /^\d+$/.test(limitText) ? Number(limitText) : 0;
  if (limit < 1 || limit > MAX_PAGE_SIZE) return bad(`"limit" must be a number from 1 to ${MAX_PAGE_SIZE}.`);

  const cursor = given('after');
  let after: Cursor | undefined;
  if (cursor !== undefined) {
    const parts = /^(\d+)_(\d+)$/.exec(cursor);
    if (!parts) return bad('"after" must be a cursor that a page of this list gave.');
    after = { date: Number(parts[1]), rowId: Number(parts[2]) };
  }
  return { ok: true, filter, after, limit };
}
