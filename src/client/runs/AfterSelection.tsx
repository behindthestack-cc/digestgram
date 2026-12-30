// What a walk's run page says about what follows its selection: what to run next, the question it
// started, or which stage after the selection failed.

import React, { useEffect, useState } from 'react';
import { Ban } from 'lucide-react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, formatNumber } from '../ui';
import { RunStatus } from './RunStatus';
import { WriteDigest } from '../digests/WriteDigest';
import { NOTHING, type RunThen } from '../../shared/thenRun';
import { countWords } from '../../shared/words';
import type { SelectionDetail } from '../../shared/collections';
import type { RunSummary } from '../../shared/types';
import { priceWords } from '../../shared/subscription';

/** `goesOn`: the page leads to continuing the stopped digest, so writing it anew must not look like the main way. */
export function AfterSelection({ run, selection, goesOn = false }: { run: RunSummary; selection: SelectionDetail; goesOn?: boolean }) {
  const then = run.stats.thenRun;
  // Before the selection is finished, the page's warnings say what went wrong.
  if (run.status === 'running' || selection.status !== 'finished' || selection.collection.status !== 'finished') return null;

  if (run.status !== 'done') {
    const what = then ? (then.choice === NOTHING ? null : 'Asking') : 'Writing the digest';
    if (!what) return null;
    const again = goesOn ? 'Writing it anew from the selection reads every post again and costs the whole price.' : 'Write it again from the selection.';
    return (
      <Card>
        <CardHeader
          title={`${what} ${run.status === 'cancelled' ? 'was cancelled' : 'failed'}`}
          subtitle={then ? undefined : `The walk and the selection are finished and kept. ${again}`}
        />
        <Next selection={selection} digest={!then} ask={Boolean(then)} primary={!goesOn} />
      </Card>
    );
  }
  if (!then) return null;
  if (then.runId) return <Question then={then} />;
  return (
    <Card>
      <CardHeader title="What to run on it" subtitle="The selection is finished. Nothing else was chosen for this run." />
      <Next selection={selection} digest ask />
    </Card>
  );
}

function Next({ selection: s, digest, ask, primary = true }: { selection: SelectionDetail; digest: boolean; ask: boolean; primary?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-4 p-5 sm:flex-row">
      {digest ? <WriteDigest selection={s} primary={primary} /> : null}
      {ask ? (
        <a href={`#/selection/${s.id}/ask`} className="inline-flex rounded-md border border-rule bg-card px-3.5 py-2 text-sm font-medium text-ink hover:bg-[#f3f0e9]">
          Ask a question
        </a>
      ) : null}
    </div>
  );
}

/** The question that was started, looked at again while its run goes on. */
function Question({ then }: { then: RunThen }) {
  const [run, setRun] = useState<RunSummary | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runId = then.runId!;
  useEffect(() => {
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () =>
      api.run(runId).then(
        (r) => {
          if (left) return;
          setRun(r.run);
          if (r.run.status === 'running') timer = setTimeout(look, 2000);
        },
        () => {
          // The link still leads there; the server may only be away for a moment.
          if (!left) timer = setTimeout(look, 10_000);
        },
      );
    void look();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [runId]);

  const cancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await api.cancelRun(runId);
    } catch (err) {
      setError((err as Error).message);
      setCancelling(false);
    }
  };
  return (
    <>
      {error && run?.status === 'running' ? <Callout tone="bad">{error}</Callout> : null}
      <AskedQuestion then={then} run={run} cancelling={cancelling} onCancel={() => void cancel()} />
    </>
  );
}

/** How the question stands that the run started: a run of its own, whose cost isn't in this one's. */
export function AskedQuestion({ then, run, cancelling, onCancel }: { then: RunThen; run: RunSummary | null; cancelling: boolean; onCancel: () => void }) {
  const running = run?.status === 'running';
  const reading = run?.stats.reading;
  return (
    <Callout tone={run?.status === 'failed' ? 'bad' : 'neutral'} title="Then run">
      <p className="[overflow-wrap:anywhere]">
        “<bdi>{then.name ?? 'the prompt'}</bdi>” was asked of the selection.{' '}
        <a className="text-accent underline" href={`#/analysis/${then.analysisId}`}>
          Open the question
        </a>
      </p>
      {run ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <RunStatus status={run.status} />
          <span>
            {reading ? `${formatNumber(reading.postsRead)} of ${countWords(reading.posts, 'post')} read · ` : ''}
            {priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)}
            {running ? ' so far' : ''}, on top of the cost below
          </span>
          {running ? (
            <Button variant="danger" size="sm" onClick={onCancel} loading={cancelling} icon={<Ban className="h-3.5 w-3.5" />}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}
      {run?.error ? <p className="mt-2 [overflow-wrap:anywhere]">{run.error}</p> : null}
    </Callout>
  );
}
