import { describe, expect, it } from 'vitest';
import { countFindings, type Countable } from '../src/shared/findingCounts.js';
import type { Column } from '../src/shared/questions.js';

/** The counts that code makes of findings (#106), which the page, the reconciler and later the export share. */

const columns: Column[] = [
  { name: 'Side', description: '', type: 'list', values: ['for', 'against', 'unclear'] },
  { name: 'Who', description: '', type: 'text', values: [] },
];

const finding = (postId: number, channelId: string, date: string, side: string): Countable => ({
  postId,
  channelId,
  channel: channelId === '1' ? 'News' : channelId === '2' ? 'News' : 'Other',
  date: Date.parse(date) / 1000,
  values: [{ value: side }, { value: 'x' }],
});

describe('counts of findings', () => {
  it('counts findings, posts and channels per value of a fixed column, per channel and per day', () => {
    const counts = countFindings(
      [
        finding(1, '1', '2026-03-01T23:59:00Z', 'for'),
        finding(1, '1', '2026-03-01T23:59:00Z', 'for'),
        finding(1, '1', '2026-03-01T23:59:00Z', 'against'),
        finding(2, '2', '2026-03-02T00:00:00Z', 'for'),
      ],
      columns,
    );
    expect(counts.columns).toEqual([
      {
        name: 'Side',
        values: [
          { value: 'for', findings: 3, posts: 2, channels: 2 },
          { value: 'against', findings: 1, posts: 1, channels: 1 },
          { value: 'unclear', findings: 0, posts: 0, channels: 0 },
        ],
      },
    ]);
    // Two channels of one title stay two channels.
    expect(counts.channels).toEqual([
      { channelId: '1', channel: 'News', findings: 3, posts: 1 },
      { channelId: '2', channel: 'News', findings: 1, posts: 1 },
    ]);
    expect(counts.days).toEqual([
      { day: '2026-03-01', findings: 3, posts: 1, channels: 1 },
      { day: '2026-03-02', findings: 1, posts: 1, channels: 1 },
    ]);
  });
});
