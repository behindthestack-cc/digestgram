// What "Run now" adds for the second question, and what the figure rests on.

import React from 'react';
import { Callout, formatDateTime, formatNumber } from '../ui';
import { expectedCost } from '../selection/words';
import { countWords } from '../../shared/words';
import type { WalkTopicCost } from '../../shared/walkTopic';

export function WalkTopicCostNote({ cost }: { cost: WalkTopicCost }) {
  return (
    <Callout tone="neutral" title="Run now asks Jev twice">
      The second question comes on top of the usual cost: <strong>{expectedCost(cost.costUsd)}</strong> for {countWords(cost.posts, 'post')}.
      <details className="mt-1">
        <summary className="cursor-pointer font-medium text-accent">Why, and what the cost rests on</summary>
        <p className="mt-1">
          The walk asks the walk topic. Afterwards Jev is asked your criteria about the posts that passed the prefilter.{' '}
          {cost.basis === 'last_run'
            ? `The last run (${formatDateTime(cost.runAt)}) had ${countWords(cost.posts, 'such post')}; the price is the current one of ${cost.model}. A new walk reads other posts, so it can be more or less.`
            : `There is no earlier run to go by, so this is for ${formatNumber(cost.posts)} posts that each fill the ${formatNumber(cost.charsPerPost)} characters Jev reads, in Latin letters, at the current price of ${cost.model}. Shorter posts cost less; posts in Cyrillic or Arabic letters take about three times as much.`}
        </p>
      </details>
    </Callout>
  );
}
