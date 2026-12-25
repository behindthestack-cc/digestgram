// The page of a run that combined two selections. It asked no model (#160).

import React from 'react';
import { Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';

export function CombineRun(props: JobProps) {
  const { run } = props;
  const combine = run.stats.combine;
  return (
    <JobPage
      {...props}
      resultIsSelection
      title={{ running: 'Combining two selections', done: 'Selections combined' }}
      about="It puts the posts of two selections into a new one, merging their collections first where they differ. No model is asked and Telegram isn’t used."
      stats={
        <>
          {combine ? <Stat label="Selections" value={formatNumber(2)} hint={<bdi className="break-words">{combine.names.join(', ')}</bdi>} /> : null}
          {combine?.posts === undefined ? null : <Stat label="Posts in it" value={formatNumber(combine.posts)} />}
        </>
      }
    />
  );
}
