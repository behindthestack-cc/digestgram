// The page of a run that writes a digest from a selection. It walked nowhere, so it has none of a walk's numbers.

import React from 'react';
import { BookOpen } from 'lucide-react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from './JobPage';
import { digestRows, fromBefore } from './digestRows';
import { UnreadNote } from './UnreadNote';
import { ContinueDigest, useContinuation } from './ContinueDigest';
import { WRITING_PHASES } from '../../shared/runPhases';
import type { RunPhase, RunStats } from '../../shared/types';
import { priceWords } from '../../shared/subscription';

const STEPS: Partial<Record<RunPhase, string>> = {
  queued: 'Starting.',
  llm_filter: 'A small model sorts the kept posts.',
  read: 'Readers go through every post.',
  write: 'The writer model writes the digest.',
  proofread: 'A small model fixes spelling and grammar.',
  render: 'The document is put together.',
};

const costHint = (before: RunStats['continues']): string =>
  before ? `For going on with this digest only. What it went on from cost ${priceWords(before.costUsd, before.subscriptionTokens)}.` : 'For writing this digest only.';

export function DigestRun(props: JobProps) {
  const { run } = props;
  const continuation = useContinuation(run);
  const tooLate = WRITING_PHASES.includes(run.phase);
  const f = run.stats.funnel;
  const rows = fromBefore(run.stats) ? [{ label: 'Read by the writer', value: f.postsInDigest, writer: true }] : digestRows(run.stats);
  return (
    <JobPage
      {...props}
      title={{ running: 'Writing a digest', done: 'Digest written' }}
      about="It writes from the posts a selection kept; Telegram isn’t used."
      step={`${STEPS[run.phase] ?? ''} ${tooLate ? 'It is too late to cancel.' : 'You can cancel until the writer starts.'}`}
      canCancel={!tooLate}
      notice={
        <>
          <UnreadNote note={run.stats.reading?.note} />
          <ContinueDigest run={run} continuation={continuation} />
        </>
      }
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
          {rows.map((row) => (
            <Stat key={row.label} label={row.label} value={run.status === 'done' || !row.writer ? formatNumber(row.value) : '—'} />
          ))}
          <Stat label="Cost" value={priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)} hint={costHint(run.stats.continues)} />
        </>
      }
    />
  );
}
