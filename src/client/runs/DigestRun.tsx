// The page of a run that writes a digest from a selection. It walked nowhere, so it has none of a walk's numbers.

import React from 'react';
import { BookOpen } from 'lucide-react';
import { Button, Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from './JobPage';
import { WRITING_PHASES } from '../../shared/runPhases';
import type { RunPhase } from '../../shared/types';

const STEPS: Partial<Record<RunPhase, string>> = {
  queued: 'Starting.',
  llm_filter: 'A small model sorts the kept posts.',
  write: 'The writer model writes the digest.',
  proofread: 'A small model fixes spelling and grammar.',
  render: 'The document is put together.',
};

export function DigestRun(props: JobProps) {
  const { run } = props;
  const tooLate = WRITING_PHASES.includes(run.phase);
  const f = run.stats.funnel;
  return (
    <JobPage
      {...props}
      title={{ running: 'Writing a digest', done: 'Digest written' }}
      about="It writes from the posts a selection kept; Telegram isn’t used."
      step={`${STEPS[run.phase] ?? ''} ${tooLate ? 'It is too late to cancel.' : 'You can cancel until the writer starts.'}`}
      canCancel={!tooLate}
      result={
        run.digestId && !run.deleted?.includes('digest') ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/digest/${run.digestId}`)} icon={<BookOpen className="h-4 w-4" />}>
            Open digest
          </Button>
        ) : null
      }
      stats={
        <>
          <Stat label="Kept by the selection" value={formatNumber(f.postsAfterJev)} />
          <Stat label="Read by the writer" value={run.status === 'done' ? formatNumber(f.postsInDigest) : '—'} />
          <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="For writing this digest only." />
        </>
      }
    />
  );
}
