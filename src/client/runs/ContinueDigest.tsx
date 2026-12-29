// What the page of a digest's run offers where its job was stopped: going on with it (#181).

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader } from '../ui';
import { costWords } from '../questions/EstimateStart';
import type { Continuation } from '../../shared/continuation';
import type { RunSummary } from '../../shared/types';
import { priceWords, spentWithBefore } from '../../shared/subscription';

/** What can be done with the run's digest, or why that can't be said; null while it isn't known and where there is nothing. */
export function useContinuation(run: RunSummary | null): Continuation | Error | null {
  const [continuation, setContinuation] = useState<Continuation | Error | null>(null);
  // Only a run that failed after its reading began can have anything here.
  const id = run?.status === 'failed' && run.analysisId && !run.digestId ? run.id : null;
  useEffect(() => {
    if (!id) return;
    let left = false;
    const show = (found: Continuation | Error) => {
      if (!left) setContinuation(found instanceof Error || Object.keys(found).length > 0 ? found : null);
    };
    api.continuation(id).then(show, show);
    return () => {
      left = true;
    };
  }, [id]);
  return continuation;
}

export function ContinueDigest({ run, continuation }: { run: RunSummary; continuation: Continuation | Error | null }) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setStarting(true);
    setError(null);
    try {
      window.location.hash = `#/run/${(await api.continueRun(run.id)).runId}`;
    } catch (err) {
      setError((err as Error).message);
      setStarting(false);
    }
  };

  if (!continuation) return null;
  if (continuation instanceof Error) return <Callout tone="bad" title="Whether this digest can be continued isn’t known">{continuation.message}</Callout>;
  const { runId, refreshId, costUsd, costHighUsd = null } = continuation;
  if (runId) return <Led title="This digest was continued" href={`#/run/${runId}`} link="Open that run" />;
  if (refreshId) return <Led title="This digest is a step of a refresh" href={`#/refresh/${refreshId}`} link="Go on there" />;
  if (costUsd === undefined) return null;
  /** By this run and those before it. */
  const spent = spentWithBefore(run.stats);
  return (
    <Card>
      <CardHeader title="Continue this digest" subtitle="What the readers read is kept, and the models and settings are those it started with." />
      <div className="space-y-3 p-5">
        <p className="text-[13px] text-ink">
          Only what wasn’t read is asked, then the digest is written: {costWords(costUsd, costHighUsd, continuation)}. Spent so far:{' '}
          {priceWords(spent.costUsd, spent.subscriptionTokens)}.
        </p>
        {error ? <Callout tone="bad">{error}</Callout> : null}
        <Button variant="primary" onClick={() => void go()} loading={starting}>
          Continue
        </Button>
      </div>
    </Card>
  );
}

function Led({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <Callout title={title}>
      <a className="text-accent underline" href={href}>
        {link}
      </a>
    </Callout>
  );
}
