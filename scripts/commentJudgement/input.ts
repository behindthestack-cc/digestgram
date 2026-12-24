/**
 * The sample of the measurement of comments (#124): JSON lines, first the posts, then the comments.
 * A line that doesn't fit stops the command, and what is said of it holds its number and the field
 * and never what stands there.
 */
import { z } from 'zod';

export interface SamplePost {
  /** 1, 2, 3 in the order of the file. What the file calls a post is not kept. */
  post: number;
  lang: string;
  text: string;
}

export interface SampleComment {
  n: number;
  post: number;
  lang: string;
  /** The comment it answers; null for the post or a comment that isn't in the file. */
  answers: number | null;
  text: string;
}

export interface Sample {
  posts: SamplePost[];
  comments: SampleComment[];
}

export class BadLine extends Error {
  constructor(line: number, field: string | null, what: string) {
    super(`Line ${line}${field ? `, field ${field}` : ''}: ${what}.`);
  }
}

const name = z.union([z.string().min(1), z.number()]);
const lang = z.string().regex(/^[a-z]{2,3}$/);
const given = z.union([z.string(), z.number(), z.record(z.string(), z.unknown()), z.array(z.unknown()), z.null()]);

const postLine = z.strictObject({ post: name, lang, date: given, text: z.string() });
const commentLine = z.strictObject({ lang, n: z.number().int(), post: name, answers: z.number().int().nullable(), date: given, reactions: given, text: z.string() });

function read<T>(schema: z.ZodType<T>, value: object, line: number): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  // An unknown key is not repeated: it could be anything.
  if (issue.code === 'unrecognized_keys') throw new BadLine(line, null, 'it has a field that the form doesn’t have');
  const field = String(issue.path[0]);
  throw new BadLine(line, field, Object.hasOwn(value, field) ? 'its value doesn’t fit' : 'it is missing');
}

export function parseSample(text: string): Sample {
  const posts: SamplePost[] = [];
  const postOf = new Map<string, number>();
  const comments: (SampleComment & { line: number })[] = [];
  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim()) return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new BadLine(line, null, 'it is no JSON');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadLine(line, null, 'it is no JSON object');
    if (!('n' in value) && comments.length === 0) {
      const p = read(postLine, value, line);
      if (postOf.has(String(p.post))) throw new BadLine(line, 'post', 'this post stands in an earlier line');
      postOf.set(String(p.post), posts.length + 1);
      posts.push({ post: posts.length + 1, lang: p.lang, text: p.text });
      return;
    }
    const c = read(commentLine, value, line);
    const post = postOf.get(String(c.post));
    if (post === undefined) throw new BadLine(line, 'post', 'no line of a post has it');
    comments.push({ line, n: c.n, post, lang: c.lang, answers: c.answers, text: c.text });
  });

  const byKey = new Map<string, number>();
  for (const c of comments) {
    if (byKey.has(keyOf(c))) throw new BadLine(c.line, 'n', 'an earlier comment of this post has the same number');
    byKey.set(keyOf(c), c.n);
  }
  for (const c of comments) {
    if (c.answers !== null && (c.answers === c.n || !byKey.has(keyOf({ post: c.post, n: c.answers })))) {
      throw new BadLine(c.line, 'answers', 'no other comment of the same post has this number');
    }
  }
  if (posts.length === 0 || comments.length === 0) throw new BadLine(1, null, 'the file needs lines for posts and then lines for comments');
  return { posts, comments: comments.map(({ line: _line, ...c }) => c) };
}

/** A comment in the stored answers: its post's number in the file and its own. */
export const keyOf = (c: { post: number; n: number }): string => `${c.post}:${c.n}`;
