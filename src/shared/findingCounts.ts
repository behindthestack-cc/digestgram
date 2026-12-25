// The counts that code makes of findings. The reconciler is given these numbers, the page shows them,
// and later the export: one function, so that they can't differ. A post with three findings is one post.

import type { UnifiedName } from './answers.js';
import type { Column, FieldValue, FindingView } from './questions.js';

/** What a finding is counted by. */
export interface Countable {
  postId: number;
  /** Two channels can have the same title. */
  channelId: string;
  channel: string;
  /** Unix seconds. */
  date: number;
  /** In the order of the columns. */
  values: FieldValue[];
}

export interface Count {
  findings: number;
  posts: number;
  channels: number;
}

export interface FindingCounts {
  /** Only the columns with a fixed list, every value of the list, also those nothing has. */
  columns: { name: string; values: ({ value: string } & Count)[] }[];
  channels: { channelId: string; channel: string; findings: number; posts: number }[];
  /** By the day in UTC, oldest first. */
  days: ({ day: string } & Count)[];
}

/** The day of a finding, in UTC, wherever one is counted, shown or sent. */
export const dayOf = (date: number): string => new Date(date * 1000).toISOString().slice(0, 10);

function tally(findings: Countable[]): Count {
  return {
    findings: findings.length,
    posts: new Set(findings.map((f) => f.postId)).size,
    channels: new Set(findings.map((f) => f.channelId)).size,
  };
}

function grouped(findings: Countable[], key: (f: Countable) => string): [string, Countable[]][] {
  const groups = new Map<string, Countable[]>();
  for (const f of findings) {
    const group = groups.get(key(f));
    if (group) group.push(f);
    else groups.set(key(f), [f]);
  }
  return [...groups];
}

export function countFindings(findings: Countable[], columns: Column[]): FindingCounts {
  return {
    columns: columns.flatMap((column, i) => {
      if (column.type !== 'list') return [];
      const byValue = new Map(grouped(findings, (f) => f.values[i]?.value ?? ''));
      return [{ name: column.name, values: column.values.map((value) => ({ value, ...tally(byValue.get(value) ?? []) })) }];
    }),
    channels: grouped(findings, (f) => f.channelId)
      .map(([channelId, of]) => ({ channelId, channel: of[0]!.channel, findings: of.length, posts: tally(of).posts }))
      .sort((a, b) => b.findings - a.findings || (a.channelId < b.channelId ? -1 : 1)),
    days: grouped(findings, (f) => dayOf(f.date))
      .map(([day, of]) => ({ day, ...tally(of) }))
      .sort((a, b) => (a.day < b.day ? -1 : 1)),
  };
}

export interface NameCounts {
  name: string;
  values: ({ value: string } & Count)[];
}

/**
 * The counts of each name in the free text columns where the answer unified spellings, as it shows
 * them, the most frequent first. The mapping is the reconciler's; the counting is code's.
 */
export function countNames(findings: Countable[], columns: Column[], names: UnifiedName[]): NameCounts[] {
  return columns.flatMap((column, i) => {
    const shownAs = new Map(names.filter((n) => n.column === column.name).map((n) => [n.value, n.shownAs]));
    if (column.type !== 'text' || shownAs.size === 0) return [];
    const named = findings.filter((f) => f.values[i]?.value);
    const values = grouped(named, (f) => shownAs.get(f.values[i]!.value) ?? f.values[i]!.value)
      .map(([value, of]) => ({ value, ...tally(of) }))
      .sort((a, b) => b.findings - a.findings || (a.value < b.value ? -1 : 1));
    return [{ name: column.name, values }];
  });
}

/** The findings that are counted and that an answer may rest on: verified and not excluded. */
export const countableFindings = (findings: FindingView[]): Countable[] =>
  findings.flatMap((f) =>
    f.verified && !f.excluded && f.postId !== null
      ? // A deleted comment has no day any more; its post and values still count.
        [{ postId: f.postId, channelId: f.channelId!, channel: f.channel!, date: f.date!, values: f.values, ...(f.comment && { comment: f.comment }) }]
      : [],
  );
