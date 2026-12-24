// What the page of a walk says about which of its numbers belongs to which topic.

import React from 'react';
import { usdWords } from '../selection/words';
import type { RunPhase, RunResult, RunStats, RunSummary } from '../../shared/types';

/** The rows of the funnel between the prefilter and the filter model. */
export function funnelRows({ funnel, walkTopic }: RunStats): { label: string; value: number }[] {
  if (!walkTopic) return [{ label: 'After Jev classifier', value: funnel.postsAfterJev }];
  if (!walkTopic.asked) return [{ label: 'Jev, by the walk topic', value: funnel.postsAfterJev }];
  return [
    { label: 'Jev, by the walk topic', value: walkTopic.asked.kept },
    { label: 'Jev, by your criteria', value: funnel.postsAfterJev },
  ];
}

/** What became of the second question, as far as the status tells: a failed run says itself why it failed. */
function secondQuestionWords(status: RunSummary['status'], asking: boolean, deleted: RunResult[]): string {
  if (asking) return 'It is being asked now, so the second count still grows. ';
  if (status === 'done') return 'The digest is written from the second. ';
  if (status === 'cancelled') {
    const incomplete = 'The run was cancelled before every post was answered, so the second count is incomplete and there is no digest. ';
    return deleted.includes('selection') ? incomplete : `${incomplete}On the page of the run’s selection, “Ask again” asks about the rest. `;
  }
  return '';
}

export function WalkTopicFunnelNote({
  stats,
  status,
  phase,
  deleted = [],
}: {
  stats: RunStats;
  status: RunSummary['status'];
  phase: RunPhase;
  /** What the run made and is gone since. */
  deleted?: RunResult[];
}) {
  const { walkTopic, cost } = stats;
  if (!walkTopic) return null;
  const second = walkTopic.asked ? cost.jevCostUsd - walkTopic.asked.jevCostUsd : null;
  const asking = status === 'running' && (phase === 'select' || phase === 'jev');
  return (
    <p className="text-[12.5px] leading-relaxed text-muted">
      This walk has a walk topic of its own. Its counts and channel scores decide which channels are walked.{' '}
      {walkTopic.asked ? (
        <>
          After the walk, Jev is asked your criteria about the same posts, so the second count is not a part of the first.{' '}
          {secondQuestionWords(status, asking, deleted)}
          The second question {asking ? 'has so far cost' : 'cost'} {usdWords(second)}
          {stats.estimate?.costUsd != null ? ` (expected ${usdWords(stats.estimate.costUsd)})` : ''}.{' '}
        </>
      ) : status === 'running' ? (
        'Your criteria are asked when the walk is done. '
      ) : (
        'Your criteria were not asked: the run ended before that. '
      )}
      {deleted.includes(walkTopic.asked ? 'walk_selection' : 'selection') ? null : (
        <a className="text-accent underline" href={`#/selection/${walkTopic.selectionId}`}>
          The walk topic’s selection
        </a>
      )}
    </p>
  );
}
