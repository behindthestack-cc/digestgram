import React from 'react';
import type { ChannelRecord } from '../shared/types';

interface Props {
  channels: { stats: Pick<ChannelRecord['stats'], 'postsAfterJev'> }[];
  /** The surviving posts in the run's funnel. */
  surviving: number;
}

/** Why a finished run's channels don't add up to its funnel. Nothing when they do. */
export function WalkCountsNote({ channels, surviving }: Props) {
  if (channels.reduce((sum, c) => sum + c.stats.postsAfterJev, 0) === surviving) return null;
  return (
    <p className="text-[12.5px] leading-relaxed text-muted">
      The “jev” counts here go by the walk’s thresholds, which decide which channels are walked further. The funnel and the
      list of posts go by the selection’s, so their numbers differ.
    </p>
  );
}
