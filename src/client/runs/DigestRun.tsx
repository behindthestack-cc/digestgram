// The page of a run that writes a digest from a selection. It walked nowhere, so it has none of a walk's numbers.

import React from 'react';
import { ArrowRight, Ban, BookOpen } from 'lucide-react';
import { RunStatus } from '../pages/Project';
import { Button, Callout, Card, Stat, formatDateTime, formatNumber, formatUsd } from '../ui';
import { RunLog } from './RunLog';
import { deletedSentence } from './RunResults';
import { WRITING_PHASES } from '../../shared/runPhases';
import type { RunEvent, RunPhase, RunSummary } from '../../shared/types';

const STEPS: Partial<Record<RunPhase, string>> = {
  queued: 'Starting.',
  llm_filter: 'A small model sorts the kept posts.',
  write: 'The writer model writes the digest.',
  proofread: 'A small model fixes spelling and grammar.',
  render: 'The document is put together.',
};

export function DigestRun({
  run,
  events,
  cancelling,
  onCancel,
}: {
  run: RunSummary;
  events: RunEvent[];
  cancelling: boolean;
  onCancel: () => void;
}) {
  const running = run.status === 'running';
  const tooLate = WRITING_PHASES.includes(run.phase);
  const f = run.stats.funnel;
  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
            <a className="hover:text-accent" href={`#/project/${run.projectId}`}>
              {run.projectName || 'project'}
            </a>{' '}
            · run
          </p>
          <h1 className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[22px] font-semibold tracking-tight text-ink">
            {running ? 'Writing a digest' : run.status === 'done' ? 'Digest written' : 'Run ended'}
            <RunStatus status={run.status} />
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            started {formatDateTime(run.createdAt)}. It writes from the posts a selection kept; Telegram isn’t used.
          </p>
          {run.deleted?.length ? <p className="mt-1 text-[13px] text-warn">{deletedSentence(run.deleted)}</p> : null}
          {running ? (
            <p className="mt-1 text-[13px] text-ink">
              {STEPS[run.phase]} {tooLate ? 'It is too late to cancel.' : 'You can cancel until the writer starts.'}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {running && !tooLate ? (
            <Button variant="danger" onClick={onCancel} loading={cancelling} icon={<Ban className="h-4 w-4" />}>
              Cancel
            </Button>
          ) : null}
          {run.digestId && !run.deleted?.includes('digest') ? (
            <Button variant="primary" onClick={() => (window.location.hash = `#/digest/${run.digestId}`)} icon={<BookOpen className="h-4 w-4" />}>
              Open digest
            </Button>
          ) : null}
          {run.selectionId ? (
            <Button onClick={() => (window.location.hash = `#/selection/${run.selectionId}`)} icon={<ArrowRight className="h-4 w-4" />}>
              Open selection
            </Button>
          ) : null}
        </div>
      </header>

      {run.error ? <Callout tone="bad">{run.error}</Callout> : null}

      <Card>
        <div className="grid grid-cols-2 gap-5 p-5 lg:grid-cols-4">
          <Stat label="Kept by the selection" value={formatNumber(f.postsAfterJev)} />
          <Stat label="Read by the writer" value={run.status === 'done' ? formatNumber(f.postsInDigest) : '—'} />
          <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="For writing this digest only." />
        </div>
        {run.selectionId ? (
          <p className="border-t border-rule px-5 py-3 text-[13px]">
            <a className="text-accent underline" href={`#/selection/${run.selectionId}`}>
              The selection and its posts
            </a>
          </p>
        ) : null}
      </Card>

      <RunLog events={events} />
    </div>
  );
}
