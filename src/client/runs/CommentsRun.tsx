// The page of a run that fetched comments.

import React from 'react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from './JobPage';

export function CommentsRun(props: JobProps) {
  const { run } = props;
  const progress = run.stats.comments;
  return (
    <JobPage
      {...props}
      title={{ running: 'Fetching comments', done: 'Comments fetched' }}
      about="It reads the newest comments under posts of a selection with your Telegram account. It joins nothing."
      result={
        run.commentSetId ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/comments/${run.commentSetId}`)}>
            Open comments
          </Button>
        ) : null
      }
      stats={
        progress ? (
          <>
            <Stat label="Posts done" value={`${formatNumber(progress.done)} of ${formatNumber(progress.posts)}`} />
            <Stat label="Comments read" value={formatNumber(progress.read)} />
          </>
        ) : null
      }
    />
  );
}
