// The walk's thresholds and those of a new selection, with where the latter come from.

import React from 'react';
import { SectionTitle } from '../ui';
import { ORIGIN_WORDS, type ThresholdOrigin } from '../../shared/selectionThresholds';
import { thresholdWords } from '../../shared/selectionSettings';
import type { PublicConfig } from '../../shared/types';

export function Thresholds({ walk, selection }: { walk: { relevanceThreshold: number; minSignal: number }; selection: PublicConfig['selection'] }) {
  return (
    <div className="border-t border-rule px-5 py-4">
      <SectionTitle>Thresholds</SectionTitle>
      <dl className="max-w-xl space-y-1.5 text-[13px]">
        <Line k="walk: Jev relevance ≥" value={walk.relevanceThreshold} />
        <Line k="walk: Jev signal ≥" value={walk.minSignal} />
        <Line k="selection: relevance ≥" value={selection.relevanceThreshold} from={selection.from.relevanceThreshold} />
        <Line k="selection: signal ≥" value={selection.minSignal} from={selection.from.minSignal} />
      </dl>
      <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
        The walk’s values decide which channels are walked further, the selection’s which posts of a new selection are kept. Lower values keep more
        of the relevant posts, and more that aren’t, which cost a little to read and give nothing.
      </p>
    </div>
  );
}

function Line({ k, value, from }: { k: string; value: number; from?: ThresholdOrigin }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">
        {k}
        {from ? <span className="block text-[12px]">from {ORIGIN_WORDS[from]}</span> : null}
      </dt>
      <dd className="font-medium text-ink tabular-nums">{thresholdWords(value)}</dd>
    </div>
  );
}
