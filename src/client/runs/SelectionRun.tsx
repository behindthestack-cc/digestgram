// The page of a run that made a selection. It walked nowhere, so it has none of a walk's numbers.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Callout, Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from './JobPage';
import { AskAgain } from '../selection/AskAgain';
import { countWords, expectedCost, usdWords } from '../selection/words';
import { valueOf } from '../../shared/snapshotValue';
import type { RunSummary } from '../../shared/types';

export function SelectionRunPage(props: JobProps) {
  const { selectionId, status } = props.run;
  const [madeFrom, setMadeFrom] = useState<string | null>(null);
  const [withoutAnswer, setWithoutAnswer] = useState(0);
  useEffect(() => {
    // While it runs, a post without an answer may just be waiting for its turn.
    if (!selectionId || status === 'running') return;
    let left = false;
    api.selection(selectionId).then(
      (r) => {
        if (left) return;
        if (!r.selection.madeFromDeleted) setMadeFrom(valueOf(r.selection.snapshot?.startedFrom) ?? null);
        setWithoutAnswer(r.selection.stages.withoutAnswer);
      },
      () => {
        /* without it only the links to Compare and to asking again are missing */
      },
    );
    return () => {
      left = true;
    };
  }, [selectionId, status]);
  return <SelectionRun {...props} madeFrom={madeFrom} withoutAnswer={withoutAnswer} />;
}

/** `madeFrom`: the selection that the new one was started from. `withoutAnswer`: how many posts Jev gave no answer for, once it has ended. */
export function SelectionRun({ madeFrom, withoutAnswer = 0, ...props }: JobProps & { madeFrom: string | null; withoutAnswer?: number }) {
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
      notice={
        run.selectionId && withoutAnswer > 0 ? (
          <Callout tone="warn">
            {countWords(withoutAnswer, 'post is', 'posts are')} without an answer from Jev. They are not drops.{' '}
            <AskAgain selectionId={run.selectionId} /> to get answers for them.
          </Callout>
        ) : null
      }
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
