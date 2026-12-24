// What the page of a walk says about which of its numbers belongs to which topic.

import React from 'react';
import { usdWords } from '../selection/words';
import type { RunStats } from '../../shared/types';

/** The rows of the funnel between the prefilter and the filter model. */
export function funnelRows({ funnel, walkTopic }: RunStats): { label: string; value: number }[] {
  if (!walkTopic) return [{ label: 'After Jev classifier', value: funnel.postsAfterJev }];
  if (!walkTopic.asked) return [{ label: 'Jev, by the walk topic', value: funnel.postsAfterJev }];
  return [
    { label: 'Jev, by the walk topic', value: walkTopic.asked.kept },
    { label: 'Jev, by your criteria', value: funnel.postsAfterJev },
  ];
}

export function WalkTopicFunnelNote({ stats }: { stats: RunStats }) {
  const { walkTopic, cost } = stats;
  if (!walkTopic) return null;
  const second = walkTopic.asked ? cost.jevCostUsd - walkTopic.asked.jevCostUsd : null;
  return (
    <p className="text-[12.5px] leading-relaxed text-muted">
      This walk had a walk topic of its own. Its counts and channel scores decide which channels were walked.{' '}
      {walkTopic.asked ? (
        <>
          Jev was then asked your criteria about the same posts, so the second count is not a part of the first. The digest is written
          from the second. The second question cost {usdWords(second)}
          {stats.estimate?.costUsd != null ? ` (expected ${usdWords(stats.estimate.costUsd)})` : ''}.{' '}
        </>
      ) : (
        'Your criteria were not asked: the walk hasn’t finished, or it ended before that. '
      )}
      <a className="text-accent underline" href={`#/selection/${walkTopic.selectionId}`}>
        The walk topic’s selection
      </a>
    </p>
  );
}
