// What code makes of a reader's answer to a question. The answer is untrusted: the post, the quote and
// every fixed value are checked here, and no field of the answer can say that a finding is verified.
//
// An answer in a form that can't be read is a wrong answer as a whole. A wrong post or a value outside
// a list is not: that finding is kept and marked.

import { passageFinder } from '../readers/closest.js';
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

function fieldOf(column: Column, said: string): FieldValue {
  if (column.type === 'text') return { value: said };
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

/** `finders` holds the search of quotes in each post, in the order of the posts. */
function rowOf(item: unknown, { columns, posts }: Asked, finders: ReturnType<typeof passageFinder>[]): { place: number; row: Omit<FindingRow, 'position'> } {
  if (!isObject(item)) throw new BadForm('a finding is not an object');
  const { quote, translation } = item;
  if (typeof quote !== 'string') throw new BadForm('a finding has no quote');
  if (typeof translation !== 'string') throw new BadForm('a finding has no translation');
  const place = placeOf(item.post, posts.length);
  const post = place < 0 ? null : posts[place]!;
  const found = post && finders[place]!(quote);
  return {
    place: place < 0 ? posts.length : place,
    row: {
      postId: post?.postId ?? null,
      quote: found?.quote ?? quote,
      readerQuote: found?.readerQuote ?? null,
      quoteStart: found?.start ?? null,
      quoteEnd: found?.end ?? null,
      translation,
      verified: Boolean(found),
      reason: found ? null : post ? 'not_in_post' : 'not_in_part',
      values: valuesOf(columns, item.values),
    },
  };
}

export function checkAnswer(answer: unknown, asked: Asked): CheckedAnswer {
  if (!isObject(answer) || !Array.isArray(answer.findings)) {
    return { ok: false, reason: 'the answer has no list “findings”' };
  }
  try {
    const finders = asked.posts.map(({ text }) => passageFinder(text));
    const rows = answer.findings.map((item) => rowOf(item, asked, finders));
    // Sorting keeps the order of the answer among the findings of one post.
    rows.sort((a, b) => a.place - b.place);
    // The same finding twice is one, also when one of the two had a slip in its quote: then the other stays.
    const unique = new Map<string, (typeof rows)[number]['row']>();
    for (const { row } of rows) {
      const key = JSON.stringify({ ...row, readerQuote: undefined });
      if (!unique.has(key) || row.readerQuote === null) unique.set(key, row);
    }
    return { ok: true, rows: [...unique.values()].map((row, position) => ({ ...row, position })) };
  } catch (err) {
    if (!(err instanceof BadForm)) throw err;
    return { ok: false, reason: err.message };
  }
}
