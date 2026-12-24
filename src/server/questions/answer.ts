// What code makes of a reader's answer to a question. The answer is untrusted: the post, the quote and
// every fixed value are checked here, and no field of the answer can say that a finding is verified.
//
// An answer in a form that can't be read is a wrong answer as a whole. A wrong post or a value outside
// a list is not: that finding is kept and marked.

import { passageFinder } from '../readers/closest.js';
import { inTurns } from '../readers/turns.js';
import { UNCLEAR, type Column, type FieldValue, type UnverifiedReason } from '../../shared/questions.js';

export interface FindingRow {
  /** Null when the model named a post that wasn't in the part. */
  postId: number | null;
  /** The stored wording of a verified quote; otherwise what the model said. */
  quote: string;
  /** What the model wrote, where the stored passage is close to it and not word for word the same. */
  readerQuote: string | null;
  quoteStart: number | null;
  quoteEnd: number | null;
  translation: string;
  verified: boolean;
  reason: UnverifiedReason | null;
  /** Its place among the findings of the part: by post, then by place in the answer. */
  position: number;
  values: FieldValue[];
}

export type CheckedAnswer = { ok: true; rows: FindingRow[] } | { ok: false; reason: string };

export interface Asked {
  columns: Column[];
  /** The posts of the part, in the order they were sent. */
  posts: { postId: number; text: string }[];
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

/** `finderOf` gives the search of quotes in the post at a place. */
function* rowOf(item: unknown, { columns, posts }: Asked, finderOf: (place: number) => ReturnType<typeof passageFinder>): Generator<void, PlacedRow> {
  if (!isObject(item)) throw new BadForm('a finding is not an object');
  const { quote, translation } = item;
  if (typeof quote !== 'string') throw new BadForm('a finding has no quote');
  if (typeof translation !== 'string') throw new BadForm('a finding has no translation');
  const place = placeOf(item.post, posts.length);
  const post = place < 0 ? null : posts[place]!;
  const found = post && (yield* finderOf(place)(quote));
  return {
    place: place < 0 ? posts.length : place,
    row: {
      postId: post?.postId ?? null,
      quote: found?.quote ?? quote,
      readerQuote: found?.readerQuote ?? null,
      quoteStart: found?.start ?? null,
      quoteEnd: found?.end ?? null,
      translation,
      verified: found?.verified ?? false,
      reason: found ? (found.verified ? null : 'wording_differs') : post ? 'not_in_post' : 'not_in_part',
      values: valuesOf(columns, item.values),
    },
  };
}

/** How much a finding's quote is trusted: the post's wording, then another form of it, then the rest. */
const rank = (row: PlacedRow['row']): number => (row.readerQuote === null ? 2 : row.verified ? 1 : 0);

function* check(answer: unknown, asked: Asked): Generator<void, CheckedAnswer> {
  if (!isObject(answer) || !Array.isArray(answer.findings)) {
    return { ok: false, reason: 'the answer has no list “findings”' };
  }
  try {
    const finders = new Map<number, ReturnType<typeof passageFinder>>();
    const finderOf = (place: number) => {
      const finder = finders.get(place) ?? passageFinder(asked.posts[place]!.text);
      finders.set(place, finder);
      return finder;
    };
    const rows: PlacedRow[] = [];
    for (const item of answer.findings) {
      rows.push(yield* rowOf(item, asked, finderOf));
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
    return { ok: true, rows: [...unique.values()].map((row, position) => ({ ...row, position })) };
  } catch (err) {
    if (!(err instanceof BadForm)) throw err;
    return { ok: false, reason: err.message };
  }
}

/** Thousands of quotes in long posts take seconds, so the server answers others in between. */
export const checkAnswer = (answer: unknown, asked: Asked): Promise<CheckedAnswer> => inTurns(check(answer, asked));
