// The page of a run that combined two selections. It asked no model (#160).

import React from 'react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';

export function CombineRun(props: JobProps) {
  const { run } = props;
  const combine = run.stats.combine;
  const made = run.selectionId && !run.deleted?.includes('selection') ? run.selectionId : null;
  return (
    <JobPage
      {...props}
      title={{ running: 'Combining two selections', done: 'Selections combined' }}
      about="It puts the posts of two selections into a new one, merging their collections first where they differ. No model is asked and Telegram isn’t used."
      result={
        made && run.status === 'done' ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/selection/${made}`)}>
            Open the selection
          </Button>
        ) : null
      }
      stats={
        <>
          {combine ? <Stat label="Of" value={formatNumber(2)} hint={<bdi className="break-words">{combine.names.join(', ')}</bdi>} /> : null}
          {combine?.posts === undefined ? null : <Stat label="Posts in it" value={formatNumber(combine.posts)} />}
        </>
      }
    />
  );
}
