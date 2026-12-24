// Says which running job keeps something from being deleted, and links to it.

import React from 'react';
import { Callout } from '../ui';
import { inUseWords, type UsingJob } from '../../shared/deletion';

export function InUse({ job }: { job: UsingJob }) {
  return (
    <Callout tone="warn" title="It can't be deleted now">
      {inUseWords(job)}{' '}
      <a className="text-accent underline" href={`#/run/${job.runId}`}>
        See the job
      </a>
    </Callout>
  );
}
