// The posts read and where each of them went; the four stages add up to the posts read.

import React from 'react';
import { Callout, Card, CardHeader, formatNumber } from '../ui';
import { AskAgain } from '../selection/AskAgain';
import { STAGE_WORDS } from '../posts/PostFilters';
import { POST_STAGES, STAGE_COUNT_KEY, type PostStage, type StageCounts } from '../../shared/postPages';

const HELP: Record<PostStage, string> = {
  dropped_prefilter: 'Fixed rules (too short, adverts, repeats) before Jev saw it.',
  no_answer: 'Jev never answered: the request failed, Jev refused, or it was never asked. These are not drops.',
  dropped_jev: 'Jev judged it off topic, too thin or a promotion.',
  kept: 'The posts of this selection.',
};

/** `beingMade`: a post without an answer may still be waiting for its turn, which is nothing to warn about. */
export function StageCountsCard({ stages, beingMade, selectionId }: { stages: StageCounts; beingMade: boolean; selectionId?: string }) {
  return (
    <Card>
      <CardHeader title="What happened to the posts" subtitle="Every post read is in exactly one of the four rows below." />
      <dl className="divide-y divide-rule">
        <Row label="Posts read" value={stages.read} strong />
        {POST_STAGES.map((s) => (
          <Row key={s} label={STAGE_WORDS[s]} value={stages[STAGE_COUNT_KEY[s]]} help={HELP[s]} />
        ))}
      </dl>
      {stages.withoutAnswer > 0 && !beingMade ? (
        <div className="p-5 pt-3">
          <Callout tone="warn">
            {formatNumber(stages.withoutAnswer)} post(s) have no answer. Filter the list below by "Without an answer" to read them.
            {selectionId ? (
              <>
                {' '}
                <AskAgain selectionId={selectionId} /> to get answers for them.
              </>
            ) : null}
          </Callout>
        </div>
      ) : null}
    </Card>
  );
}

function Row({ label, value, help, strong }: { label: string; value: number; help?: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-2.5">
      <dt className="min-w-0">
        <span className={strong ? 'text-[14px] font-semibold text-ink' : 'text-[13.5px] text-ink'}>{label}</span>
        {help ? <span className="block text-[12px] leading-snug text-muted">{help}</span> : null}
      </dt>
      <dd className="text-[15px] font-semibold text-ink tabular-nums">{formatNumber(value)}</dd>
    </div>
  );
}
