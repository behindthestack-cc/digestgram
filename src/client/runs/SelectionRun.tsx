// The page of a run that made a selection. It walked nowhere, so it has none of a walk's numbers.

import React from 'react';
import { ArrowRight, Ban } from 'lucide-react';
import { RunStatus } from '../pages/Project';
import { Button, Callout, Card, Stat, formatDateTime, formatNumber, formatUsd } from '../ui';
import { RunLog } from './RunLog';
import type { RunEvent, RunSummary } from '../../shared/types';

export function SelectionRun({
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
  const f = run.stats.funnel;
  const done = run.status === 'done';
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
            {run.status === 'running' ? 'Making a selection' : done ? 'Selection made' : 'Run ended'}
            <RunStatus status={run.status} />
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            started {formatDateTime(run.createdAt)}. It judges the posts of a collection again, from Jev’s stored answers.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {run.status === 'running' ? (
            <Button variant="danger" onClick={onCancel} loading={cancelling} icon={<Ban className="h-4 w-4" />}>
              Cancel
            </Button>
          ) : null}
          {run.selectionId ? (
            <Button
              variant={done ? 'primary' : 'secondary'}
              onClick={() => (window.location.hash = `#/selection/${run.selectionId}`)}
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Open selection
            </Button>
          ) : null}
        </div>
      </header>

      {run.error ? <Callout tone="bad">{run.error}</Callout> : null}

      <Card>
        <div className="grid grid-cols-2 gap-5 p-5 lg:grid-cols-4">
          {done ? (
            <>
              <Stat label="Posts in the collection" value={formatNumber(f.postsFetched)} />
              <Stat label="Past the prefilter" value={formatNumber(f.postsAfterPrefilter)} />
              <Stat label="Kept" value={formatNumber(f.postsAfterJev)} />
            </>
          ) : null}
          <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="No model is asked and Telegram isn’t used." />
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
