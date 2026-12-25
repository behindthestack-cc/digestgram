// The page of a run that merged collections. It walked nowhere and asked no model.

import React from 'react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';

export function MergeRun(props: JobProps) {
  const { run } = props;
  const merge = run.stats.merge;
  const made = run.collectionId && !run.deleted?.includes('collection') ? run.collectionId : null;
  return (
    <JobPage
      {...props}
      title={{ running: 'Merging collections', done: 'Collections merged' }}
      about="It puts the posts of the parts into a new collection, each once. No model is asked and Telegram isn’t used."
      result={
        made ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/collection/${made}`)}>
            Open the collection
          </Button>
        ) : null
      }
      stats={
        <>
          {merge ? <Stat label="Parts" value={formatNumber(merge.names.length)} hint={<span className="break-words">{merge.names.join(', ')}</span>} /> : null}
          {merge?.posts === undefined ? null : <Stat label="Posts" value={formatNumber(merge.posts)} />}
          {merge?.channels === undefined ? null : <Stat label="Channels" value={formatNumber(merge.channels)} />}
        </>
      }
    />
  );
}
