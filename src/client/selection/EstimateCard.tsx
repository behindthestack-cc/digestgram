// What asking Jev will take, before it starts.

import React from 'react';
import { Callout, Card, CardHeader, Spinner, formatNumber } from '../ui';
import type { AskEstimate } from '../../shared/newSelection';
import { countWords } from '../../shared/words';
import { timeWords, usdWords } from './words';

export function EstimateCard({ ask, stale }: { ask: AskEstimate; stale: boolean }) {
  return (
    <Card>
      <CardHeader title="What it would take" action={stale ? <Spinner /> : null} />
      <div className="space-y-2 p-5 text-[13px]" aria-live="polite">
        {ask.posts === 0 ? (
          <p className="text-ink">Jev already answered this question about every post, so nothing is asked and it costs nothing.</p>
        ) : (
          <>
            <p className="text-[15px] text-ink">
              Jev is asked about <span className="font-semibold tabular-nums">{countWords(ask.posts, 'post')}</span> in{' '}
              {countWords(ask.requests, 'request')}, which takes {timeWords(ask.seconds)}.
            </p>
            <p className="text-ink">
              Expected cost: <span className="font-semibold">{usdWords(ask.costUsd)}</span>. The real cost is shown afterwards.
            </p>
            {ask.reused > 0 ? <p className="text-muted">{countWords(ask.reused, 'stored answer is', 'stored answers are')} used again.</p> : null}
          </>
        )}
        {ask.why ? <p className="text-warn">{ask.why}</p> : null}
        {ask.refusedBefore > 0 ? (
          <p className="text-muted">Jev refused {formatNumber(ask.refusedBefore)} of these posts before, and may refuse them again.</p>
        ) : null}
        {ask.blocked ? <Callout tone="bad">{ask.blocked}</Callout> : null}
      </div>
    </Card>
  );
}
