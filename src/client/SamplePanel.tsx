import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Callout, Card, CardHeader } from './ui';
import type { SampleResponse } from '../shared/planner';
import { priceWords } from '../shared/subscription';
import { PlannerSpend } from './PlannerSpend';

/**
 * The settings step's sample paragraph: what the writer drafts from a few posts of the chosen
 * seeds, with its cost and "Regenerate". Regenerate stays disabled until the brief (or the
 * seeds, language or effort it was written from) is edited, or the last sample failed.
 */
export function SamplePanel({
  sample,
  loading,
  error,
  canRegenerate,
  spendUsd,
  spendTokens,
  onRegenerate,
}: {
  sample: SampleResponse | null;
  loading: boolean;
  error: string | null;
  canRegenerate: boolean;
  spendUsd: number;
  spendTokens?: number;
  onRegenerate: () => void;
}) {
  return (
    <Card>
      <CardHeader
        title="Sample paragraph"
        subtitle={
          sample && sample.paragraph ? (
            <>
              from {sample.postsUsed} post{sample.postsUsed === 1 ? '' : 's'} of your seeds · cost {priceWords(sample.costUsd, sample.subscriptionTokens)}
            </>
          ) : (
            'One paragraph written from a few posts of your seeds, so you can judge the brief by its output.'
          )
        }
        action={
          <PlannerSpend
            usd={spendUsd}
            tokens={spendTokens}
            button={
              <Button size="sm" onClick={onRegenerate} loading={loading} disabled={!canRegenerate && error === null} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                Regenerate
              </Button>
            }
          />
        }
      />
      <div className="space-y-3 p-5">
        {loading ? <p className="text-[13px] text-muted">Writing the sample…</p> : null}
        {error ? <Callout tone="bad">{error}</Callout> : null}
        {!loading && !error && sample?.note ? <Callout tone="warn">{sample.note}</Callout> : null}
        {!loading && !error && sample?.paragraph ? (
          <p data-sample-paragraph className="text-[14px] leading-relaxed text-ink">
            {sample.paragraph}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
