// The last numbers of a run's funnel: what the models of the digest got of the posts.

import type { RunStats } from '../../shared/types';

export interface DigestFunnelRow {
  label: string;
  value: number;
  /** The writer's numbers, which the digest is made of. */
  writer?: boolean;
}

/** A run from before the readers had a filter model, or wrote without one: its numbers keep their names. */
export const fromBefore = ({ reading, llmFilterUsed, funnel }: RunStats) => !reading && (llmFilterUsed || funnel.postsAfterLlm > 0);

export function digestRows(stats: RunStats): DigestFunnelRow[] {
  const f = stats.funnel;
  if (fromBefore(stats)) {
    return [
      { label: stats.llmFilterUsed ? 'After filter model' : 'Filter model skipped (small corpus)', value: f.postsAfterLlm },
      { label: 'Handed to the writer', value: f.postsInDigest, writer: true },
    ];
  }
  return [
    { label: 'Read by the readers', value: stats.reading?.postsRead ?? 0 },
    { label: 'Given to the writer in full', value: f.postsInFull ?? 0, writer: true },
    { label: 'Given to the writer as a gist', value: f.postsAsGist ?? 0, writer: true },
  ];
}
