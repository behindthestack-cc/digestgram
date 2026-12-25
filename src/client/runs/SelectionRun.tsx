// The page of a run that made a selection. It walked nowhere, so it has none of a walk's numbers.

import React from 'react';
import { Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from './JobPage';
import { AfterRun, useMadeSelection } from './AfterRun';
import { expectedCost, usdWords } from '../selection/words';
import { countWords } from '../../shared/words';
import { sourceSelectionId } from '../../shared/madeFrom';
import type { RunSummary } from '../../shared/types';
import type { SelectionDetail } from '../../shared/collections';

export function SelectionRunPage(props: JobProps) {
  const selection = useMadeSelection(props.run.selectionId, props.run.status === 'running');
  const madeFrom = selection && !selection.madeFromDeleted && !selection.startedElsewhere ? sourceSelectionId(selection.snapshot) : null;
  return <SelectionRun {...props} madeFrom={madeFrom} selection={selection} />;
}

/** `madeFrom`: the selection that the new one was started from. `selection`: what was made, once it has ended. */
export function SelectionRun({ madeFrom, selection, ...props }: JobProps & { madeFrom: string | null; selection?: SelectionDetail | null }) {
  const { run } = props;
  const f = run.stats.funnel;
  const done = run.status === 'done';
  const estimate = run.stats.estimate;
  return (
    <JobPage
      {...props}
      title={{ running: 'Making a selection', done: 'Selection made' }}
      about={`It judges the posts of a collection again, from Jev’s stored answers${
        estimate ? ', and asks Jev about the posts that have none for this question' : ''
      }.`}
      resultIsSelection
      notice={selection ? <AfterRun selection={selection} /> : null}
      stats={
        <>
          {done ? (
            <>
              <Stat label="Posts in the collection" value={formatNumber(f.postsFetched)} />
              <Stat label="Past the prefilter" value={formatNumber(f.postsAfterPrefilter)} />
              <Stat label="Kept" value={formatNumber(f.postsAfterJev)} />
            </>
          ) : null}
          {estimate ? (
            <Stat label="Cost" value={usdWords(run.stats.cost.totalUsd)} hint={estimateWords(estimate)} />
          ) : (
            <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="No model is asked and Telegram isn’t used." />
          )}
        </>
      }
      links={
        done && madeFrom ? (
          <>
            {' · '}
            <a className="text-accent underline" href={`#/compare/${madeFrom}/${run.selectionId}`}>
              Compare the old and the new one
            </a>
          </>
        ) : null
      }
    />
  );
}

function estimateWords({ costUsd, posts, requests, reused }: NonNullable<RunSummary['stats']['estimate']>): string {
  const again = reused > 0 ? ` ${countWords(reused, 'stored answer was', 'stored answers were')} used again.` : '';
  return `Before the start: ${expectedCost(costUsd)}, for ${countWords(posts, 'post')} in ${countWords(requests, 'request')}.${again} Telegram isn’t used.`;
}
