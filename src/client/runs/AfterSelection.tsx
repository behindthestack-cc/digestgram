// What a walk's run page says about what follows its selection: what to run next, the question it
// started, or which stage after the selection failed.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Callout, Card, CardHeader } from '../ui';
import { RunStatus } from '../pages/Project';
import { WriteDigest } from '../digests/WriteDigest';
import { NOTHING } from '../../shared/thenRun';
import type { SelectionDetail } from '../../shared/collections';
import type { RunSummary } from '../../shared/types';

export function AfterSelection({ run, selection }: { run: RunSummary; selection: SelectionDetail }) {
  const then = run.stats.thenRun;
  // Before the selection is finished, the page's warnings say what went wrong.
  if (run.status === 'running' || selection.status !== 'finished' || selection.collection.status !== 'finished') return null;

  if (run.status !== 'done') {
    const what = then ? (then.choice === NOTHING ? null : 'Asking') : 'Writing the digest';
    if (!what) return null;
    return (
      <Card>
        <CardHeader
          title={`${what} ${run.status === 'cancelled' ? 'was cancelled' : 'failed'}`}
          subtitle={then ? undefined : 'The walk and the selection are finished and kept. Write it again from the selection.'}
        />
        <Next selection={selection} digest={!then} ask={Boolean(then)} />
      </Card>
    );
  }
  if (!then) return null;
  if (then.runId) return <Question runId={then.runId} name={then.name ?? 'the prompt'} />;
  return (
    <Card>
      <CardHeader title="What to run on it" subtitle="The selection is finished. Nothing else was chosen for this run." />
      <Next selection={selection} digest ask />
    </Card>
  );
}

function Next({ selection: s, digest, ask }: { selection: SelectionDetail; digest: boolean; ask: boolean }) {
  return (
    <div className="flex flex-col items-start gap-4 p-5 sm:flex-row">
      {digest ? <WriteDigest selection={s} primary /> : null}
      {ask ? (
        <a href={`#/selection/${s.id}/ask`} className="inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]">
          Ask a question
        </a>
      ) : null}
    </div>
  );
}

/** The run of the question that was started, with how it stands. */
function Question({ runId, name }: { runId: string; name: string }) {
  const [status, setStatus] = useState<RunSummary['status'] | null>(null);
  useEffect(() => {
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () =>
      api.run(runId).then(
        (r) => {
          if (left) return;
          setStatus(r.run.status);
          if (r.run.status === 'running') timer = setTimeout(look, 2000);
        },
        () => {
          /* the link still leads there */
        },
      );
    void look();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [runId]);
  return (
    <Callout tone={status === 'failed' ? 'bad' : 'neutral'} title="Then run">
      <span dir="auto">{name}</span> was asked of the selection.{' '}
      <a className="text-accent underline" href={`#/run/${runId}`}>
        See the question
      </a>
      {status ? (
        <span className="ml-2 inline-block align-middle">
          <RunStatus status={status} />
        </span>
      ) : null}
    </Callout>
  );
}
