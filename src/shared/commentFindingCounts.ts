// The counts that code makes of findings of comments (#125): of comments and of the posts they stand
// under, never of channels, and of nobody over several posts. The reconciler and the page use them.

import type { UnifiedName } from './answers.js';
import { dayOf, type Countable } from './findingCounts.js';
import type { Column, CommentAuthor } from './questions.js';

export interface CountableComment extends Countable {
  comment: { msgId: number; by: CommentAuthor | null };
}

export const isCommentFinding = <F extends Countable>(f: F): f is F & CountableComment => (f as Partial<CountableComment>).comment !== undefined;

export const postFindings = <F extends Countable>(findings: F[]): F[] => findings.filter((f) => !isCommentFinding(f));
export const commentFindings = <F extends Countable>(findings: F[]): (F & CountableComment)[] => findings.filter(isCommentFinding);

export interface CommentCount {
  comments: number;
  posts: number;
}

export function tallyComments(findings: CountableComment[]): CommentCount {
  return {
    comments: new Set(findings.map((f) => `${f.postId}:${f.comment.msgId}`)).size,
    posts: new Set(findings.map((f) => f.postId)).size,
  };
}

/** Per fixed column, how many comments have each value. */
export const countCommentColumns = (findings: CountableComment[], columns: Column[]) =>
  columns.flatMap((column, i) =>
    column.type === 'list'
      ? [{ name: column.name, values: column.values.map((value) => ({ value, ...tallyComments(findings.filter((f) => f.values[i]?.value === value)) })) }]
      : [],
  );

/** The counts of each name in the free text columns whose spellings were put together, the most frequent first. */
export function countCommentNames(findings: CountableComment[], columns: Column[], names: UnifiedName[]) {
  return columns.flatMap((column, i) => {
    const shownAs = new Map(names.filter((n) => n.column === column.name).map((n) => [n.value, n.shownAs]));
    if (column.type !== 'text' || shownAs.size === 0) return [];
    const by = new Map<string, CountableComment[]>();
    for (const f of findings) {
      const value = f.values[i]?.value;
      if (!value) continue;
      const name = shownAs.get(value) ?? value;
      by.set(name, [...(by.get(name) ?? []), f]);
    }
    const values = [...by].map(([value, of]) => ({ value, ...tallyComments(of) })).sort((a, b) => b.comments - a.comments || (a.value < b.value ? -1 : 1));
    return [{ name: column.name, values }];
  });
}

/** By the day in UTC the comment was written, oldest first. */
export function countCommentDays(findings: CountableComment[]): ({ day: string } & CommentCount)[] {
  const by = new Map<string, CountableComment[]>();
  // A deleted comment has no day any more.
  for (const f of findings) if (f.date !== null) by.set(dayOf(f.date), [...(by.get(dayOf(f.date)) ?? []), f]);
  return [...by].map(([day, of]) => ({ day, ...tallyComments(of) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
