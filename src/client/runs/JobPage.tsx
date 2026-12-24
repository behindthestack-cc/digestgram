// What the page of every job shows that starts from a collection or a selection that is there already.

import React from 'react';
import { ArrowRight, Ban } from 'lucide-react';
import { RunStatus } from '../pages/Project';
import { Button, Callout, Card, formatDateTime } from '../ui';
import { RunLog } from './RunLog';
import { deletedSentence } from './RunResults';
import type { RunEvent, RunSummary } from '../../shared/types';

export interface JobProps {
  run: RunSummary;
  events: RunEvent[];
  cancelling: boolean;
  onCancel: () => void;
}

export function JobPage({
  run,
  events,
  cancelling,
  onCancel,
  title,
  about,
  step,
  canCancel = true,
  result,
  resultIsSelection = false,
  notice,
  stats,
  links,
}: JobProps & {
  /** What the job does, and what it did. */
  title: { running: string; done: string };
  about: React.ReactNode;
  /** What is going on right now. */
  step?: React.ReactNode;
  /** False once a cancel would come too late. */
  canCancel?: boolean;
  /** The button to what the job made, when that isn't its selection. */
  result?: React.ReactNode;
  /** Whether the selection is what the job makes. */
  resultIsSelection?: boolean;
  notice?: React.ReactNode;
  stats: React.ReactNode;
  /** Beside the link to the selection. */
  links?: React.ReactNode;
}) {
  const running = run.status === 'running';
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
            {running ? title.running : done ? title.done : 'Run ended'}
            <RunStatus status={run.status} />
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            started {formatDateTime(run.createdAt)}. {about}
          </p>
          {run.deleted?.length ? <p className="mt-1 text-[13px] text-warn">{deletedSentence(run)}</p> : null}
          {running && step ? <p className="mt-1 text-[13px] text-ink">{step}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {running && canCancel ? (
            <Button variant="danger" onClick={onCancel} loading={cancelling} icon={<Ban className="h-4 w-4" />}>
              Cancel
            </Button>
          ) : null}
          {result}
          {run.selectionId ? (
            <Button
              variant={resultIsSelection && done ? 'primary' : 'secondary'}
              onClick={() => (window.location.hash = `#/selection/${run.selectionId}`)}
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Open selection
            </Button>
          ) : null}
        </div>
      </header>

      {run.error ? <Callout tone="bad">{run.error}</Callout> : null}
      {notice}

      <Card>
        <div className="grid grid-cols-2 gap-5 p-5 lg:grid-cols-4">{stats}</div>
        {run.selectionId ? (
          <p className="border-t border-rule px-5 py-3 text-[13px]">
            <a className="text-accent underline" href={`#/selection/${run.selectionId}`}>
              The selection and its posts
            </a>
            {links}
          </p>
        ) : null}
      </Card>

      <RunLog events={events} />
    </div>
  );
}
