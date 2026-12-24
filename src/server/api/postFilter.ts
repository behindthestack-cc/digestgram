// The query string of a list of posts.

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, POST_STAGES, type PostFilter, type PostStage } from '../../shared/postPages.js';
import type { Cursor } from '../db/postPages.js';

type Query = Record<string, unknown>;

export type ParsedPostQuery =
  | { ok: true; filter: PostFilter; after: Cursor | undefined; limit: number }
  | { ok: false; error: string };

/** `selection` says whether the list has verdicts to filter by. */
export function parsePostQuery(query: Query, selection: boolean): ParsedPostQuery {
  const given = (name: string): string | undefined => {
    const v = query[name];
    return v === undefined || v === '' ? undefined : String(v);
  };
  const bad = (error: string): ParsedPostQuery => ({ ok: false, error });
  const filter: PostFilter = {};

  const stage = given('stage');
  const reason = given('reason');
  if (!selection && (stage || reason)) return bad('A collection has no verdicts, so it can\'t be filtered by stage or reason.');
  if (stage) {
    if (!(POST_STAGES as readonly string[]).includes(stage)) return bad(`Unknown stage. Use one of: ${POST_STAGES.join(', ')}.`);
    filter.stage = stage as PostStage;
  }
  if (reason) {
    // Old data holds codes that no version writes any more, so any code is a reason; other text is not.
    if (!/^[a-z0-9_]{1,40}$/.test(reason)) return bad('A reason is a code such as "too_short".');
    filter.reason = reason;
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
