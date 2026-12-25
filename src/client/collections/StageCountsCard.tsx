// The posts read and where each of them went; the four stages add up to the posts read.

import React from 'react';
import { Card, formatNumber } from '../ui';
import { CHOSEN_STAGE_WORDS, STAGE_WORDS } from '../posts/PostFilters';
import { CHANGES_STAGE_WORDS, COMBINED_STAGE_WORDS, POST_STAGES, STAGE_COUNT_KEY, type PostStage, type StageCounts, type Unjudged } from '../../shared/postPages';

const HELP: Record<PostStage, string> = {
  dropped_prefilter: 'Fixed rules (too short, adverts, repeats) before Jev saw it.',
  no_answer: 'Jev never answered: the request failed, Jev refused, or it was never asked. These are not drops.',
  dropped_jev: 'Jev judged it off topic, too thin or a promotion.',
  kept: 'The posts of this selection.',
};

export function StageCountsCard({ stages, chosen = false }: { stages: StageCounts; /** Nothing judged the posts (#113, #160). */ chosen?: Unjudged }) {
  if (chosen) {
    const words = chosen === 'combined' ? COMBINED_STAGE_WORDS : chosen === 'changes' ? CHANGES_STAGE_WORDS : CHOSEN_STAGE_WORDS;
    return (
      <Card>
        <dl className="grid grid-cols-3 gap-x-4 px-5 py-3.5">
          <Count label="Posts read" value={stages.read} />
          <Count label={words.kept} value={stages.kept} />
          <Count label={words.dropped_jev} value={stages.droppedByJev} />
        </dl>
      </Card>
    );
  }
  return (
    <Card>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-3.5 sm:grid-cols-5">
        <Count label="Posts read" value={stages.read} />
        {POST_STAGES.map((s) => (
          <Count key={s} label={STAGE_WORDS[s]} value={stages[STAGE_COUNT_KEY[s]]} />
        ))}
      </dl>
      <details className="border-t border-rule px-5 py-2.5">
        <summary className="cursor-pointer text-[12.5px] font-medium text-accent">What these mean</summary>
        <dl className="mt-2 space-y-2">
          <p className="text-[12.5px] text-muted">Every post read is in exactly one of the four groups.</p>
          {POST_STAGES.map((s) => (
            <div key={s}>
              <dt className="text-[13px] text-ink">{STAGE_WORDS[s]}</dt>
              <dd className="text-[12px] leading-snug text-muted">{HELP[s]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </Card>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] leading-snug text-muted">{label}</dt>
      <dd className="text-[17px] font-semibold text-ink tabular-nums">{formatNumber(value)}</dd>
    </div>
  );
}
