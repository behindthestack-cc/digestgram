// What code makes of a reader's answer to a question. The answer is untrusted: the post, the quote and
// every fixed value are checked here, and no field of the answer can say that a finding is verified.
//
// An answer in a form that can't be read is a wrong answer as a whole. A wrong post or a value outside
// a list is not: that finding is kept and marked.

import { passageFinder } from '../readers/closest.js';
import { inTurns } from '../readers/turns.js';
import type { Side } from '../../shared/commentSide.js';
import { passageKey, type FindingRow } from '../db/findingRow.js';
import { withoutCommenterNumbers } from '../commenterNumbers.js';
import { UNCLEAR, type Column, type FieldValue } from '../../shared/questions.js';

export type { FindingRow };

export type CheckedAnswer = { ok: true; rows: FindingRow[] } | { ok: false; reason: string };

export interface Asked {
  columns: Column[];
  /** The posts of the part, in the order they were sent. */
  posts: { postId: number; text: string; comments?: { msgId: number; text: string; unchosen?: true; side?: Side }[] }[];
  /** The question reads comments: a finding may be of one, and no value may name a commenter. */
  comments?: boolean;
}

class BadForm extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const scalar = (v: unknown): v is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof v);
const fold = (s: string) => s.trim().toLowerCase();

/** A value as text; null and missing are empty; a list of values is joined. */
function textOf(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (scalar(value)) return String(value).trim();
  if (Array.isArray(value) && value.every(scalar)) return value.map((v) => String(v).trim()).join(', ');
  throw new BadForm('a value is neither a text nor a number');
}

/** How a reader that was told “unclear” for lists writes that it has nothing for a free text. */
const NOTHING = new RegExp(`^${UNCLEAR}\\s*\\.?$`, 'i');

function fieldOf(column: Column, said: string): FieldValue {
  if (column.type === 'text') return { value: NOTHING.test(said) ? '' : said };
  if (said === '') return { value: UNCLEAR };
  const found = column.values.find((v) => fold(v) === fold(said));
  return found !== undefined ? { value: found } : { value: UNCLEAR, said };
}

function valuesOf(columns: Column[], values: unknown): FieldValue[] {
  if (values !== undefined && values !== null && !isObject(values)) throw new BadForm('“values” is not an object');
  const given = new Map(Object.entries(values ?? {}).map(([name, v]) => [fold(name), v]));
  return columns.map((column) => fieldOf(column, textOf(given.get(fold(column.name)))));
}

/** The place of the post in the part, or -1 for a number that wasn't given. */
function placeOf(post: unknown, posts: number): number {
  if (typeof post !== 'number' && typeof post !== 'string') throw new BadForm('a finding names no post');
  const number = typeof post === 'string' && /^\s*\d{1,9}\s*$/.test(post) ? Number(post) : post;
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= posts ? number - 1 : -1;
}

interface PlacedRow {
  /** The place of its post in the part. */
  place: number;
  row: Omit<FindingRow, 'position'>;
}

/** The post itself, where a comment has the number of its place in the entry. */
const POST = -1;

/** Which text a finding says it is of: the post where it names no comment, null for a comment that wasn't given. */
function slotOf(comment: unknown, comments: number): number | null {
  if (comment === undefined || comment === null || comment === '') return POST;
  const number = typeof comment === 'string' && /^\s*\d{1,9}\s*$/.test(comment) ? Number(comment) : comment;
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= comments ? number - 1 : null;
}

/** The text a slot of an entry stands for. */
const textAt = (post: Asked['posts'][number], slot: number): string => (slot === POST ? post.text : post.comments![slot]!.text);

type Finder = (place: number, slot: number) => ReturnType<typeof passageFinder>;

/**
 * Which text of an entry the quote is of. The named one, where it holds it. Otherwise the one other
 * text that holds it word for word; never one that doesn't, and none where several do.
 */
function* located(post: Asked['posts'][number], place: number, named: number | null, quote: string, finderOf: Finder) {
  const found = named === null ? null : yield* finderOf(place, named)(quote);
  if (found?.verified) return { slot: named!, found };
  const holding: { slot: number; found: typeof found }[] = [];
  for (let slot = POST; slot < (post.comments?.length ?? 0); slot++) {
    if (slot === named) continue;
    const other = yield* finderOf(place, slot)(quote);
    if (other?.verified && other.readerQuote === null) holding.push({ slot, found: other });
  }
  return holding.length === 1 ? holding[0]! : { slot: named ?? POST, found };
}

/** What an item of the answer has to have to be a finding at all. */
function formOf(item: unknown): { item: Record<string, unknown>; quote: string; translation: string } {
  if (!isObject(item)) throw new BadForm('a finding is not an object');
  const { quote, translation } = item;
  if (typeof quote !== 'string') throw new BadForm('a finding has no quote');
  if (typeof translation !== 'string') throw new BadForm('a finding has no translation');
  return { item, quote, translation };
}

/** The post and the text a finding names, and where its quote stands in them. */
function* sourceOf(item: Record<string, unknown>, quote: string, { posts, comments }: Asked, finderOf: Finder) {
  const place = placeOf(item.post, posts.length);
  const post = place < 0 ? null : posts[place]!;
  const named = post && comments ? slotOf(item.comment, post.comments?.length ?? 0) : POST;
  const { slot, found } = !post
    ? { slot: POST, found: null }
    : comments
      ? yield* located(post, place, named, quote, finderOf)
      : { slot: POST, found: yield* finderOf(place, POST)(quote) };
  return { place: place < 0 ? posts.length : place, post, named, comment: slot === POST ? undefined : post!.comments![slot]!, found };
}

type Source = ReturnType<typeof sourceOf> extends Generator<unknown, infer R> ? R : never;

/** Why a finding is not verified; null where it is. */
function reasonOf({ post, named, comment, found }: Source): FindingRow['reason'] {
  if (found) return found.verified ? null : 'wording_differs';
  if (!post) return 'not_in_part';
  if (named === null) return 'no_such_comment';
  return comment ? 'not_in_comment' : 'not_in_post';
}

/** The quote as it stands in its text where it was found, else as the reader wrote it. */
function quoteFields(found: Source['found'], quote: string, said: (text: string) => string) {
  return {
    quote: found?.quote ?? said(quote),
    readerQuote: typeof found?.readerQuote === 'string' ? said(found.readerQuote) : null,
    quoteStart: found?.start ?? null,
    quoteEnd: found?.end ?? null,
  };
}

/**
 * `finderOf` gives the search of quotes in one text of the entry at a place. Null for what is said of a
 * comment that wasn't chosen: it was sent for context only.
 */
function* rowOf(given: unknown, asked: Asked, finderOf: Finder): Generator<void, PlacedRow | null> {
  const { item, quote, translation } = formOf(given);
  const source = yield* sourceOf(item, quote, asked, finderOf);
  const { place, post, comment, found } = source;
  if (comment?.unchosen) return null;
  const said = (text: string) => (asked.comments ? withoutCommenterNumbers(text) : text);
  return {
    place,
    row: {
      postId: post?.postId ?? null,
      ...quoteFields(found, quote, said),
      translation: said(translation),
      verified: found?.verified ?? false,
      reason: reasonOf(source),
      values: valuesOf(asked.columns, item.values).map((v) => ({ value: said(v.value), ...(v.said === undefined ? {} : { said: said(v.said) }) })),
      ...(comment ? { commentMsgId: comment.msgId, ...(comment.side ? { side: comment.side } : {}) } : {}),
    },
  };
}

/** How much a finding's quote is trusted: the post's wording, then another form of it, then the rest. */
const rank = (row: PlacedRow['row']): number => (row.readerQuote === null ? 2 : row.verified ? 1 : 0);

/**
 * A text that stands in several entries is read as often, and each time in other words: of a passage,
 * what one entry gave stays, the first with the best quote. One entry may say several things of it.
 */
function oncePerEntry(rows: PlacedRow[], among: Set<PlacedRow['row']>): PlacedRow['row'][] {
  const listed = rows.filter(({ row }) => among.has(row));
  const from = new Map<string, PlacedRow>();
  for (const r of listed) {
    const best = from.get(passageKey(r.row));
    if (!best || rank(r.row) > rank(best.row)) from.set(passageKey(r.row), r);
  }
  return listed.filter(({ place, row }) => from.get(passageKey(row))!.place === place).map(({ row }) => row);
}

function* check(answer: unknown, asked: Asked): Generator<void, CheckedAnswer> {
  if (!isObject(answer) || !Array.isArray(answer.findings)) {
    return { ok: false, reason: 'the answer has no list “findings”' };
  }
  try {
    const finders = new Map<string, ReturnType<typeof passageFinder>>();
    const finderOf: Finder = (place, slot) => {
      const key = `${place} ${slot}`;
      const finder = finders.get(key) ?? passageFinder(textAt(asked.posts[place]!, slot));
      finders.set(key, finder);
      return finder;
    };
    const rows: PlacedRow[] = [];
    for (const item of answer.findings) {
      const row = yield* rowOf(item, asked, finderOf);
      if (row) rows.push(row);
      yield;
    }
    // Sorting keeps the order of the answer among the findings of one post.
    rows.sort((a, b) => a.place - b.place);
    // The same finding twice is one, also when one of the two had a slip in its quote: then the other stays.
    const unique = new Map<string, PlacedRow['row']>();
    for (const { row } of rows) {
      const key = JSON.stringify({ ...row, readerQuote: undefined, verified: undefined, reason: undefined });
      const kept = unique.get(key);
      if (!kept || rank(row) > rank(kept)) unique.set(key, row);
    }
    const kept = asked.comments ? oncePerEntry(rows, new Set(unique.values())) : [...unique.values()];
    return { ok: true, rows: kept.map((row, position) => ({ ...row, position })) };
  } catch (err) {
    if (!(err instanceof BadForm)) throw err;
    return { ok: false, reason: err.message };
  }
}

/** Thousands of quotes in long posts take seconds, so the server answers others in between. */
export const checkAnswer = (answer: unknown, asked: Asked): Promise<CheckedAnswer> => inTurns(check(answer, asked));
