// The page of a run that fetched comments.

import React from 'react';
import { Button, Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from './JobPage';

export function CommentsRun(props: JobProps) {
  const { run } = props;
  const progress = run.stats.comments;
  const judging = run.stats.judging;
  // A run without the fetch's numbers only asks Jev.
  const fetches = progress !== undefined;
  return (
    <JobPage
      {...props}
      title={
        fetches
          ? { running: run.phase === 'judge' ? 'Judging comments' : 'Fetching comments', done: 'Comments fetched' }
          : { running: 'Judging comments', done: 'Comments judged' }
      }
      about={
        fetches
          ? 'It reads comments under posts of a selection with your Telegram account, joining nothing, and then asks Jev about them.'
          : 'It asks Jev for answers that the comments of a set lack. It reads nothing from Telegram.'
      }
      result={
        run.commentSetId ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/comments/${run.commentSetId}`)}>
            Open comments
          </Button>
        ) : null
      }
      stats={
        <>
          {progress ? (
            <>
              <Stat label="Posts done" value={`${formatNumber(progress.done)} of ${formatNumber(progress.posts)}`} />
              <Stat label="Comments read" value={formatNumber(progress.read)} />
              {progress.requests === undefined ? null : <Stat label="Requests to Telegram" value={formatNumber(progress.requests)} />}
            </>
          ) : null}
          {judging ? (
            <>
              <Stat
                label="Comments judged"
                value={`${formatNumber(judging.done - judging.without)} of ${formatNumber(judging.comments)}`}
                hint={judging.without ? `${formatNumber(judging.without)} without an answer` : undefined}
              />
              <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} />
            </>
          ) : null}
        </>
      }
    />
  );
}
