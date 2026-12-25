// What one selection decided about a post.

import React from 'react';
import { Pill } from '../ui';
import { JevPill } from '../JevPill';
import { isUnjudgedReason, reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import type { PostVerdict } from '../../shared/postPages';
import { STAGE_WORDS } from './PostFilters';

/** Where the selection left the post, and what Jev said about it. */
export function VerdictPills({ verdict }: { verdict: PostVerdict }) {
  const { stage, reason, jev } = verdict;
  // Chosen from findings or combined: nothing judged it, so there is no score to show.
  if (jev && isUnjudgedReason(jev.reason)) {
    return (
      <Pill tone={jev.keep ? 'ok' : 'neutral'} wrap>
        {reasonWords(jev.reason!)}
      </Pill>
    );
  }
  // Jev's own pill says that a post is without an answer, and why.
  if (jev && isWithoutAnswer(jev.reason)) return <JevPill verdict={jev} />;
  const tone = stage === 'kept' ? 'ok' : stage === 'no_answer' ? 'warn' : stage === 'dropped_jev' ? 'neutral' : 'bad';
  return (
    <>
      <Pill tone={tone} wrap>
        {STAGE_WORDS[stage]}
        {stage === 'dropped_prefilter' && reason ? `: ${reasonWords(reason)}` : ''}
      </Pill>
      {jev && stage !== 'dropped_prefilter' ? <JevPill verdict={jev} /> : null}
    </>
  );
}
