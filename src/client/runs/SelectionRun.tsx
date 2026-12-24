// The page of a run that made a selection. It walked nowhere, so it has none of a walk's numbers.

import React, { useEffect, useState } from 'react';
import { ArrowRight, Ban } from 'lucide-react';
import { api } from '../api';
import { RunStatus } from '../pages/Project';
import { Button, Callout, Card, Stat, formatDateTime, formatNumber, formatUsd } from '../ui';
import { RunLog } from './RunLog';
import { AskAgain } from '../selection/AskAgain';
import { countWords, expectedCost, usdWords } from '../selection/words';
import { valueOf } from '../../shared/snapshotValue';
import type { RunEvent, RunSummary } from '../../shared/types';

interface SelectionRunProps {
  run: RunSummary;
  events: RunEvent[];
  cancelling: boolean;
  onCancel: () => void;
}

export function SelectionRunPage(props: SelectionRunProps) {
  const { selectionId, status } = props.run;
  const [madeFrom, setMadeFrom] = useState<string | null>(null);
  const [withoutAnswer, setWithoutAnswer] = useState(0);
  useEffect(() => {
    // While it runs, a post without an answer may just be waiting for its turn.
    if (!selectionId || status === 'running') return;
    let left = false;
    api.selection(selectionId).then(
      (r) => {
        if (left) return;
        setMadeFrom(valueOf(r.selection.snapshot?.startedFrom) ?? null);
        setWithoutAnswer(r.selection.stages.withoutAnswer);
      },
      () => {
        /* without it only the links to Compare and to asking again are missing */
      },
    );
    return () => {
      left = true;
    };
  }, [selectionId, status]);
  return <SelectionRun {...props} madeFrom={madeFrom} withoutAnswer={withoutAnswer} />;
}

/** `madeFrom`: the selection that the new one was started from. `withoutAnswer`: how many posts Jev gave no answer for, once it has ended. */
export function SelectionRun({
  run,
  events,
  cancelling,
  onCancel,
  madeFrom,
  withoutAnswer = 0,
}: SelectionRunProps & { madeFrom: string | null; withoutAnswer?: number }) {
  const f = run.stats.funnel;
  const done = run.status === 'done';
  const estimate = run.stats.estimate;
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
            started {formatDateTime(run.createdAt)}. It judges the posts of a collection again, from Jev’s stored answers
            {estimate ? ', and asks Jev about the posts that have none for this question' : ''}.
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
      {run.selectionId && withoutAnswer > 0 ? (
        <Callout tone="warn">
          {countWords(withoutAnswer, 'post is', 'posts are')} without an answer from Jev. They are not drops.{' '}
          <AskAgain selectionId={run.selectionId} /> to get answers for them.
        </Callout>
      ) : null}

      <Card>
        <div className="grid grid-cols-2 gap-5 p-5 lg:grid-cols-4">
          {done ? (
            <>
              <Stat label="Posts in the collection" value={formatNumber(f.postsFetched)} />
              <Stat label="Past the prefilter" value={formatNumber(f.postsAfterPrefilter)} />
              <Stat label="Kept" value={formatNumber(f.postsAfterJev)} />
            </>
          ) : null}
          {estimate ? (
            <Stat
              label="Cost"
              value={usdWords(run.stats.cost.totalUsd)}
              hint={`Before the start: ${expectedCost(estimate.costUsd)}, for ${countWords(estimate.posts, 'post')} in ${countWords(estimate.requests, 'request')}.${estimate.reused > 0 ? ` ${countWords(estimate.reused, 'stored answer was', 'stored answers were')} used again.` : ''} Telegram isn’t used.`}
            />
          ) : (
            <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="No model is asked and Telegram isn’t used." />
          )}
        </div>
        {run.selectionId ? (
          <p className="border-t border-rule px-5 py-3 text-[13px]">
            <a className="text-accent underline" href={`#/selection/${run.selectionId}`}>
              The selection and its posts
            </a>
            {done && madeFrom ? (
              <>
                {' · '}
                <a className="text-accent underline" href={`#/compare/${madeFrom}/${run.selectionId}`}>
                  Compare the old and the new one
                </a>
              </>
            ) : null}
          </p>
        ) : null}
      </Card>

      <RunLog events={events} />
    </div>
  );
}
