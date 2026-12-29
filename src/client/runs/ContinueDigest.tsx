// What the page of a digest's run offers where its job was stopped: going on with it (#181).

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, formatUsd } from '../ui';
import { costWords } from '../questions/EstimateStart';
import type { Continuation } from '../../shared/continuation';
import type { RunSummary } from '../../shared/types';

export function ContinueDigest({ run }: { run: RunSummary }) {
  const [continuation, setContinuation] = useState<Continuation>({});
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only a run that failed after its reading began can have anything here.
  const asks = run.status === 'failed' && Boolean(run.analysisId) && !run.digestId;
  useEffect(() => {
    if (!asks) return;
    let left = false;
    api.continuation(run.id).then(
      (c) => {
        if (!left) setContinuation(c);
      },
      () => {
        /* without it the page offers nothing more than the selection does */
      },
    );
    return () => {
      left = true;
    };
  }, [run.id, asks]);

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

  if (!asks) return null;
  const { runId, refreshId, costUsd, costHighUsd } = continuation;
  if (runId) return <Led title="This digest was continued" href={`#/run/${runId}`} link="Open that run" />;
  if (refreshId) return <Led title="This digest is a step of a refresh" href={`#/refresh/${refreshId}`} link="Go on there" />;
  if (costUsd === undefined) return null;
  return (
    <Card>
      <CardHeader title="Continue this digest" subtitle="What the readers read is kept, and the models and settings are those it started with." />
      <div className="space-y-3 p-5">
        <p className="text-[13px] text-ink">
          Only what wasn’t read is asked, then the digest is written: {costWords(costUsd, costHighUsd ?? null)}, on top of the{' '}
          {formatUsd(run.stats.cost.totalUsd + (run.stats.continues?.costUsd ?? 0))} spent so far.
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
