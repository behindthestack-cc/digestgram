// The counts that code makes of findings. The reconciler is given these numbers, the page shows them,
// and later the export: one function, so that they can't differ. A post with three findings is one post.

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

const dayOf = (date: number): string => new Date(date * 1000).toISOString().slice(0, 10);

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

/** The findings that are counted and that an answer may rest on: verified and not excluded. */
export const countableFindings = (findings: FindingView[]): Countable[] =>
  findings.flatMap((f) =>
    f.verified && !f.excluded && f.postId !== null
      ? [{ postId: f.postId, channelId: f.channelId!, channel: f.channel!, date: f.date!, values: f.values }]
      : [],
  );
