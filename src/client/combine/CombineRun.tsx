// The page of a run that combined two selections. It asked no model (#160).

import React from 'react';
import { Callout, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';

export function CombineRun(props: JobProps) {
  const { run } = props;
  const combine = run.stats.combine;
  // A run that ended without its selection names a collection only when it merged one.
  const merged = run.status !== 'running' && run.status !== 'done' ? run.collectionId : null;
  return (
    <JobPage
      {...props}
      resultIsSelection
      title={{ running: 'Combining two selections', done: 'Selections combined' }}
      about="It puts the posts of two selections into a new one, merging their collections first where they differ. No model is asked and Telegram isn’t used."
      notice={
        merged ? (
          <Callout tone="accent">
            The two collections were merged before the run ended, and the{' '}
            <a className="text-accent underline" href={`#/collection/${merged}`}>
              merged collection
            </a>{' '}
            is kept. Combining the two selections again uses it.
          </Callout>
        ) : null
      }
      stats={
        <>
          {combine ? <Stat label="Selections" value={formatNumber(2)} hint={<bdi className="break-words">{combine.names.join(', ')}</bdi>} /> : null}
          {combine?.posts === undefined ? null : <Stat label="Posts in it" value={formatNumber(combine.posts)} />}
        </>
      }
    />
  );
}
