// What "Run now" adds for the second question, and what the figure rests on.

import React from 'react';
import { Callout, formatDateTime, formatNumber } from '../ui';
import { expectedCost } from '../selection/words';
import { countWords } from '../../shared/words';
import type { WalkTopicCost } from '../../shared/walkTopic';

export function WalkTopicCostNote({ cost }: { cost: WalkTopicCost }) {
  return (
    <Callout tone="neutral" title="Run now asks Jev twice">
      The walk asks the walk topic. Afterwards Jev is asked your criteria about the posts that passed the prefilter:{' '}
      <strong>{expectedCost(cost.costUsd)}</strong> on top of the usual cost.{' '}
      {cost.basis === 'last_run'
        ? `That is for the ${countWords(cost.posts, 'post')} of the last run (${formatDateTime(cost.runAt)}), at the current price of ${cost.model}. A new walk reads other posts, so it can be more or less.`
        : `There is no run yet, so this is for ${formatNumber(cost.posts)} posts that each fill the ${formatNumber(cost.charsPerPost)} characters Jev reads, in Latin letters, at the current price of ${cost.model}. Shorter posts cost less; posts in Cyrillic or Arabic letters take about three times as much.`}
    </Callout>
  );
}
